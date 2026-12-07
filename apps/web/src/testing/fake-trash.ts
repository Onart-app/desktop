import { failAfterOnce, refusal, refuseOnce } from './fake-refusal.ts';

import type { FakeGallery } from './fake-gallery.ts';
import type { Frame } from '@onart/contracts';

/**
 * `frames.trash` over the gallery's frames (`change` is the gallery's own): it may refuse once with a typed `CONFLICT` reason
 * (`trashRefusal`, nothing changes) or trash the first `trashFailAfter` frames and then fail (a file that would not move).
 */
export function trashApi(
  gallery: FakeGallery,
  change: (ids: string[], apply: (frame: Frame) => Frame) => { items: Frame[] },
) {
  const trashed = (frame: Frame): Frame => ({ ...frame, status: 'trashed', trashedAt: Date.now() });
  return (input: { ids: string[] }) => {
    gallery.calls.trash.push(input.ids);
    return (
      refuseOnce(gallery, 'trashRefusal') ??
      failAfterOnce(gallery, 'trashFailAfter', input.ids, (went) => change(went, trashed)) ??
      Promise.resolve(change(input.ids, trashed))
    );
  };
}

/** The frames of a purge call that the studio holds back, by why. */
interface PurgeHolds {
  lost: string[];
  waiting: string[];
  there: string[];
  unreadable: string[];
  busy: string[];
}

/**
 * The refusal of a purge, nothing changed: frames whose move waits refuse a `forget` and a named call, frames on a missing drive a named
 * one, frames on a drive that is there a `forget`.
 */
function purgeRefusal(
  { lost, waiting, there, unreadable, busy }: PurgeHolds,
  { forget, named }: { forget: boolean; named: boolean },
) {
  // the first that applies and names a frame: the studio's order of refusals
  const rules: readonly [boolean, string, string[]][] = [
    [named, 'in-use', busy],
    [forget || named, 'unreadable', unreadable],
    [forget || (named && lost.length === 0), 'unsettled', waiting],
    [forget, 'reachable', there],
    [named, 'unreachable', lost],
  ];
  const hit = rules.find(([applies, , ids]) => applies && ids.length > 0);
  return hit === undefined
    ? undefined
    : refusal({ code: 'CONFLICT', reason: hit[1], details: { ids: hit[2] } });
}

/**
 * `frames.purge` over the gallery's frames: trashed ones (live ones too with `active` or `forget`) turn `purged` and `frame.updated` names
 * them. A frame in `purgeUnreachable` (its drive is not there) refuses a named call as `unreachable` with its ids, is left by `all`
 * (the answer names it) and goes only with `forget`. A frame in `purgeUnsettled` is refused (`unsettled`) or left the same way, and
 * `forget` does not take it, nor one in `purgeReachable` (`reachable`). A frame in `purgeUnreadable` is refused (`unreadable`) or left the same
 * way, `forget` too; one in `purgeInUse` is refused whole when named and silently left by `all`. The call number `purgeFailAt` rejects.
 */
export function purgeApi(gallery: FakeGallery, send: (type: string, data: unknown) => void) {
  return (
    input: { ids: string[]; versionOnly?: true; active?: true; forget?: true } | { all: true },
  ) => {
    gallery.calls.purge.push(input);
    if (gallery.purgeFailAt === gallery.calls.purge.length) {
      gallery.purgeFailAt = null;
      return Promise.reject(new Error('a file would not go'));
    }
    const forget = 'forget' in input;
    const wanted =
      'all' in input
        ? gallery.frames.filter((frame) => frame.status === 'trashed').map((frame) => frame.id)
        : input.ids;
    const lost = forget ? [] : wanted.filter((id) => gallery.purgeUnreachable.includes(id));
    const waiting = wanted.filter((id) => gallery.purgeUnsettled.includes(id));
    const there = forget ? wanted.filter((id) => gallery.purgeReachable.includes(id)) : [];
    const unreadable = wanted.filter((id) => gallery.purgeUnreadable.includes(id));
    const busy = forget ? [] : wanted.filter((id) => gallery.purgeInUse.includes(id));
    const refused = purgeRefusal(
      { lost, waiting, there, unreadable, busy },
      { forget, named: !('all' in input) },
    );
    if (refused !== undefined) {
      return Promise.reject(refused);
    }
    // `active` trashes the live frames first, as the studio does in the same call (no `frames.trash` call is made)
    const live = forget || 'active' in input;
    const purged = gallery.frames.filter(
      (frame) =>
        wanted.includes(frame.id) &&
        !lost.includes(frame.id) &&
        !waiting.includes(frame.id) &&
        !unreadable.includes(frame.id) &&
        !busy.includes(frame.id) &&
        (frame.status === 'trashed' || (live && frame.status === 'active')),
    );
    gallery.frames = gallery.frames.map((frame) =>
      purged.includes(frame) ? { ...frame, status: 'purged' as const } : frame,
    );
    if (purged.length > 0) {
      send('frame.updated', { ids: purged.map((frame) => frame.id) });
    }
    return Promise.resolve({
      purged: purged.length,
      ids: purged.map((frame) => frame.id),
      ...(lost.length > 0 ? { unreachable: lost } : {}),
      ...(waiting.length > 0 ? { unsettled: waiting } : {}),
      ...(unreadable.length > 0 ? { unreadable } : {}),
    });
  };
}

/** The fake gallery's purge settings, all empty: no frame is held back, no call fails. */
export function noPurgeHolds() {
  return {
    purgeUnreachable: [] as string[],
    purgeUnsettled: [] as string[],
    purgeUnreadable: [] as string[],
    purgeInUse: [] as string[],
    purgeReachable: [] as string[],
    purgeFailAt: null as number | null,
  };
}
