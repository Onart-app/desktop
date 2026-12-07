import { MAX_FRAMES_PER_CALL } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../../testing/fake-gallery.ts';
import { mountHooks } from '../../testing/hook-app.ts';
import { until } from '../../testing/until.ts';
import { usePurgeFrames } from './use-purge.ts';

import type { FrameId, ProjectId } from '@onart/contracts';
import type { MountedHooks } from '../../testing/hook-app.ts';

const lines = (): ReturnType<typeof w>['web']['shared']['lib']['conflictLines'] =>
  w().web.shared.lib.conflictLines;
/** What «Очистити кошик» says of the one frame it left, for the reason's line (lower-case). */
const leftOne = (reason: string): string =>
  w().web.features.frameActions.left(1, reason.toLowerCase());

const opened: MountedHooks<unknown>[] = [];
afterEach(() => {
  for (const one of opened.splice(0)) {
    one.unmount();
  }
  clearToasts();
});

/** Two trashed frames, the first on a drive that is not there, and the purge hook over them. */
function build() {
  const gallery = makeFakeGallery();
  const home = (gallery.studio.projects[0]?.id ?? '') as ProjectId;
  gallery.frames = [0, 1].map(() => fakeFrame({ projectId: home, status: 'trashed' }));
  const [lost, reachable] = gallery.frames.map((frame) => frame.id) as [FrameId, FrameId];
  gallery.purgeUnreachable = [lost];
  const mounted = mountHooks(gallery.studio.client, () => usePurgeFrames());
  opened.push(mounted);
  return { gallery, purge: mounted.api, lost, reachable };
}

/** Presses the button of the toast on screen and waits for the rows to end. */
async function pressForget(
  gallery: ReturnType<typeof build>['gallery'],
  id: string,
): Promise<void> {
  const toast = toasts.at(-1);
  expect(toast?.action?.label).toBe(lines().forgetOnly);
  toast?.action?.run();
  await until(() => {
    expect(gallery.frames.find((frame) => frame.id === id)?.status).toBe('purged');
  });
}

describe('a purge whose frames lie on a drive that is not there', () => {
  it('says so, deletes nothing, and «Видалити лише записи» ends only the rows', async () => {
    const { gallery, purge, lost, reachable } = build();

    await purge({ ids: [lost, reachable] });

    expect(toasts.at(-1)?.text).toBe(lines().unreachable);
    expect(gallery.frames.map((frame) => frame.status)).toEqual(['trashed', 'trashed']);
    await pressForget(gallery, lost);
    expect(gallery.calls.purge.at(-1)).toEqual({ ids: [lost], forget: true });
    expect(gallery.frames.find((frame) => frame.id === reachable)?.status).toBe('trashed');
  });

  it('says why «Видалити лише записи» was refused when the drive came back meanwhile, and ends no row', async () => {
    const { gallery, purge, lost, reachable } = build();
    await purge({ ids: [lost, reachable] });
    gallery.purgeReachable = [lost];

    toasts.at(-1)?.action?.run();

    await until(() => {
      expect(toasts.at(-1)?.text).toBe(lines().reachable);
    });
    expect(gallery.frames.map((frame) => frame.status)).toEqual(['trashed', 'trashed']);
  });

  it('ends only the row of the frame «Очистити кошик» left when «Видалити лише записи» is pressed', async () => {
    // the purge calls and the toast's words are proven end to end by the trash view's test; this is the press that test does not make
    const { gallery, purge, lost, reachable } = build();

    await purge({ ids: [lost, reachable] }, { leaveRefused: true });

    await pressForget(gallery, lost);
    expect(gallery.calls.purge.at(-1)).toEqual({ ids: [lost], forget: true });
    expect(gallery.frames.find((frame) => frame.id === reachable)?.status).toBe('purged');
  });

  it('names the frames the whole trash left, and offers the same way out', async () => {
    const { gallery, purge, lost, reachable } = build();

    await purge({ all: true, workspaceId: 'wsp_0000000001' });

    expect(gallery.frames.find((frame) => frame.id === reachable)?.status).toBe('purged');
    expect(toasts.at(-1)?.text).toBe(leftOne(lines().unreachable));
    await pressForget(gallery, lost);
    expect(gallery.calls.purge.at(-1)).toEqual({ ids: [lost], forget: true });
  });
});

describe('a purge whose frames wait for a move to be put back on a drive that is there', () => {
  /** The first frame is held by a waiting move mark; no drive is missing. */
  function buildWaiting() {
    const built = build();
    built.gallery.purgeUnreachable = [];
    built.gallery.purgeUnsettled = [built.lost];
    return built;
  }

  it('says so with its own words and offers no «Видалити лише записи»', async () => {
    const { gallery, purge, lost, reachable } = buildWaiting();

    await purge({ ids: [lost, reachable] });

    expect(toasts.at(-1)?.text).toBe(lines().unsettled);
    expect(toasts.at(-1)?.action).toBeUndefined();
    expect(gallery.frames.map((frame) => frame.status)).toEqual(['trashed', 'trashed']);
  });

  it('is left by «Очистити кошик» with the other counted frames purged, and no way out', async () => {
    const { gallery, purge, lost, reachable } = buildWaiting();

    await purge({ ids: [lost, reachable] }, { leaveRefused: true });

    expect(gallery.frames.find((frame) => frame.id === reachable)?.status).toBe('purged');
    expect(gallery.frames.find((frame) => frame.id === lost)?.status).toBe('trashed');
    expect(toasts.at(-1)?.text.startsWith(leftOne(lines().unsettled))).toBe(true);
    expect(toasts.at(-1)?.action).toBeUndefined();
  });

  it('is named by the whole trash as left, and again with no way out', async () => {
    const { gallery, purge, lost, reachable } = buildWaiting();

    await purge({ all: true, workspaceId: 'wsp_0000000001' });

    expect(gallery.frames.find((frame) => frame.id === reachable)?.status).toBe('purged');
    expect(gallery.frames.find((frame) => frame.id === lost)?.status).toBe('trashed');
    expect(toasts.at(-1)?.text.startsWith(leftOne(lines().unsettled))).toBe(true);
    expect(toasts.at(-1)?.action).toBeUndefined();
  });
});

describe('a purge whose frames lie on a drive that did not answer', () => {
  /** The first frame is on a drive that could not be read; no drive is missing. */
  function buildUnreadable() {
    const built = build();
    built.gallery.purgeUnreachable = [];
    built.gallery.purgeUnreadable = [built.lost];
    return built;
  }

  it('says so with its own words, deletes nothing and offers no «Видалити лише записи»', async () => {
    const { gallery, purge, lost, reachable } = buildUnreadable();

    await purge({ ids: [lost, reachable] });

    expect(toasts.at(-1)?.text).toBe(lines().unreadable);
    expect(toasts.at(-1)?.action).toBeUndefined();
    expect(gallery.frames.map((frame) => frame.status)).toEqual(['trashed', 'trashed']);
  });

  it('is left by «Очистити кошик» with the other counted frames purged, and no way out', async () => {
    const { gallery, purge, lost, reachable } = buildUnreadable();

    await purge({ ids: [lost, reachable] }, { leaveRefused: true });

    expect(gallery.frames.find((frame) => frame.id === reachable)?.status).toBe('purged');
    expect(gallery.frames.find((frame) => frame.id === lost)?.status).toBe('trashed');
    expect(toasts.at(-1)?.text).toBe(leftOne(lines().unreadable));
    expect(toasts.at(-1)?.action).toBeUndefined();
  });
});

describe('«Очистити кошик» over frames a job reads', () => {
  it('sets them aside, purges the others and names what it left', async () => {
    const { gallery, purge, lost, reachable } = build();
    gallery.purgeUnreachable = [];
    gallery.purgeInUse = [lost];

    await purge({ ids: [lost, reachable] }, { leaveRefused: true });

    expect(gallery.frames.find((frame) => frame.id === reachable)?.status).toBe('purged');
    expect(gallery.frames.find((frame) => frame.id === lost)?.status).toBe('trashed');
    expect(toasts.at(-1)?.text).toBe(leftOne(lines().inUse));
  });

  it('still ends the call whole when it is not «Очистити кошик»', async () => {
    const { gallery, purge, lost, reachable } = build();
    gallery.purgeUnreachable = [];
    gallery.purgeInUse = [lost];

    await purge({ ids: [lost, reachable] });

    expect(toasts.at(-1)?.text).toBe(lines().inUse);
    expect(gallery.frames.map((frame) => frame.status)).toEqual(['trashed', 'trashed']);
  });
});

describe('a purge that fails midway through a batch', () => {
  it('names the frames the earlier parts left before it says it failed', async () => {
    const { gallery, purge, lost } = build();
    gallery.purgeUnreachable = [];
    gallery.purgeUnsettled = [lost];
    // 501 ids make two calls of the contract's cap; the first meets the waiting frame (a refused call, then the rest), the third fails
    const more = Array.from({ length: MAX_FRAMES_PER_CALL }, (_unused, i) => `frm_x${String(i)}`);
    gallery.purgeFailAt = 3;

    await purge({ ids: [lost, ...more] as FrameId[] }, { leaveRefused: true });

    expect(toasts.map((toast) => toast.text)).toEqual([
      leftOne(lines().unsettled),
      w().common.deleteFailed,
    ]);
  });
});
