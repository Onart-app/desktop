import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, ref } from 'vue';

import { invalidateFrames } from '../../entities/frame/index.ts';
import { useScopeAnonymous } from '../../entities/project/index.ts';
import { useRemoteRights } from '../../entities/settings/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import {
  chunks,
  conflictLine,
  errorReason,
  refusalToast,
  useActStore,
} from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { frameActionWords } from './frame-menu.ts';
import { isFrameInUse, lostIds, trashFailureToast, unreachableIds } from './frame-refusal.ts';
import { useForgetOffer } from './use-forget.ts';

import type { FrameId, FramesPurged, FramesPurgeInput, WorkspaceId } from '@onart/contracts';
import type { StudioClient } from '../../shared/api/index.ts';
import type { LostReason } from './frame-refusal.ts';
import type { ComputedRef } from 'vue';

/**
 * Whether this browser may delete frames for good: the PC itself, or another device while its right «Видалити назавжди» is on (the server refuses `frames.purge`
 * otherwise, the active anonymous session's own frames apart). Follows the right live. Call it in `setup`.
 */
export function usePurgeAllowed(): ComputedRef<boolean> {
  const { door } = useRemoteRights();
  return computed(() => door('destroy').open);
}

/**
 * Whether Shift makes «У кошик» the delete for good here: where a device may delete for good (`usePurgeAllowed`), and never in the anonymous session,
 * which has no trash. Call it in `setup`.
 */
export function useShiftForGood(): ComputedRef<boolean> {
  const anonymous = useScopeAnonymous();
  const allowed = usePurgeAllowed();
  return computed(() => allowed.value && !anonymous.value);
}

/** What «Очистити кошик» says when it left `count` frames in the trash, `why` being the line of the reason (their drive, their move). */
function leftLine(count: number, why: string): string {
  return w().web.features.frameActions.left(count, why.toLowerCase());
}

/** The frames a purge set aside, by why: the toast names each group once the purge is over. */
type Aside = Record<LostReason, FrameId[]>;

/** A fresh, empty {@link Aside}. */
const noneAside = (): Aside => ({ unreachable: [], unreadable: [], unsettled: [], 'in-use': [] });

/**
 * Names what a purge left: the frames on a drive that is not there with «Видалити лише записи» (the one way out), the others (a move
 * that waits, a drive that did not answer, a job that reads them) in `conflictLine`'s words with none.
 */
function nameLeft(aside: Aside, offerForget: ReturnType<typeof useForgetOffer>): void {
  if (aside.unreachable.length > 0) {
    offerForget(
      leftLine(aside.unreachable.length, w().web.shared.lib.conflictLines.unreachable),
      aside.unreachable,
    );
  }
  for (const reason of ['unsettled', 'unreadable', 'in-use'] as const) {
    if (aside[reason].length > 0) {
      // all three reasons are worded by `conflictLine`: an answer to the press, not a failure
      showToast({
        text: leftLine(aside[reason].length, conflictLine(reason) ?? w().common.deleteFailed),
      });
    }
  }
}

/** The toast of a purge of live frames (`active`) that failed for a reason other than a job reading one: the trash step may have happened, nothing is lost. */
const purgeAfterTrashText = (): string => w().web.features.frameActions.leftInTrash;

/**
 * The toast of a purge the studio refused or that failed: the frames' drive, a move that waits, a job that reads a live frame, another
 * refusal `conflictLine` words (a job that reads a trashed frame, the gallery moving), or the plain line.
 */
function failedPurge(
  error: unknown,
  input: FramesPurgeInput,
  offerForget: ReturnType<typeof useForgetOffer>,
): void {
  const lost = unreachableIds(error);
  const reason = errorReason(error);
  if (lost !== null) {
    offerForget(w().web.shared.lib.conflictLines.unreachable, lost);
  } else if (reason === 'unsettled' || reason === 'unreadable') {
    showToast(refusalToast(conflictLine(reason), w().common.deleteFailed));
  } else if ('ids' in input && input.active === true) {
    showToast(
      isFrameInUse(error)
        ? trashFailureToast(error, input.ids.length)
        : refusalToast(null, purgeAfterTrashText()),
    );
  } else {
    showToast(refusalToast(conflictLine(errorReason(error)), w().common.deleteFailed));
  }
}

/** How a purge treats a refusal for frames that cannot go now. */
interface PurgeOptions {
  /**
   * «Очистити кошик» over named ids: frames the studio refuses as `unreachable`, `unreadable`, `unsettled` or `in-use` are set aside
   * and named, and the other named frames are purged at once, as `all` leaves them. Absent, such a refusal ends the call whole.
   */
  readonly leaveRefused?: true;
}

/** `usePurgeFrames`'s function: purges `input`; `options` say how a refusal for frames that cannot go now is met. */
export type PurgeFrames = (input: FramesPurgeInput, options?: PurgeOptions) => Promise<void>;

/**
 * `frames.purge` of the named frames of `call`; while the studio refuses some as `unreachable`, `unreadable`, `unsettled` or `in-use` it sets those aside
 * (pushed to `aside`) and asks again for the rest, nothing having been deleted by a refused call. A refusal that names none of the
 * frames still to go, or any other failure, is passed on.
 */
async function purgeLeavingRefused(
  client: StudioClient,
  call: Extract<FramesPurgeInput, { ids: unknown }>,
  aside: Aside,
): Promise<FramesPurged> {
  let ids = call.ids;
  for (;;) {
    try {
      return ids.length === 0
        ? { purged: 0, ids: [] }
        : await client.frames.purge({ ...call, ids });
    } catch (error) {
      const lost = lostIds(error);
      const rest = lost === null ? ids : ids.filter((id) => !lost.ids.includes(id));
      if (lost === null || rest.length === ids.length) {
        throw error;
      }
      aside[lost.reason].push(...ids.filter((id) => lost.ids.includes(id)));
      ids = rest;
    }
  }
}

/**
 * Deletes frames for good (the user already confirmed, so there is no «Скасувати»: it cannot be undone): trashed ones, or live ones with
 * `active` (Shift), which the studio trashes first in the same call. The tiles leave the gallery and the trash's count, and the
 * history rows about the frames go dead (the trash step of an `active` purge enters the history with no row of its own); a failure is a short
 * toast: a job reading a live frame says so as «У кошик» does and nothing moved, any other failure of an `active` purge says the frames may
 * lie in the trash. Frames whose drive is not there are refused whole (named ones) or left in the trash (the whole trash): the toast says so
 * and offers «Видалити лише записи» for them; frames whose move waits to be put back, or whose drive did not answer, are refused or
 * left the same way with their own words and no offer (their files may be there). With `leaveRefused` (the counted frames of
 * «Очистити кошик») the named frames the studio refuses (also those a job reads) are left too and the others go; a batch that fails
 * midway still names what the earlier parts left. Call it in `setup`.
 */
export function usePurgeFrames(): PurgeFrames {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const acts = useActStore();
  const offerForget = useForgetOffer();
  return async (input, options) => {
    const aside = noneAside();
    try {
      // the contract caps a call at 500 ids
      const calls = 'ids' in input ? chunks(input.ids).map((ids) => ({ ...input, ids })) : [input];
      const gone: FrameId[] = [];
      try {
        for (const call of calls) {
          const done =
            'ids' in call && options?.leaveRefused === true
              ? await purgeLeavingRefused(client, call, aside)
              : await client.frames.purge(call);
          gone.push(...done.ids);
          aside.unreachable.push(...(done.unreachable ?? []));
          aside.unsettled.push(...(done.unsettled ?? []));
          aside.unreadable.push(...(done.unreadable ?? []));
        }
      } finally {
        // the history rows about the frames that lost their files can never flip again, a call that failed midway included
        acts.framesGone(gone);
      }
      await invalidateFrames(queryClient, orpc);
      nameLeft(aside, offerForget);
    } catch (error) {
      // what the parts before the failing one left is told first: nothing is dropped silently
      nameLeft(aside, offerForget);
      failedPurge(error, input, offerForget);
    }
  };
}

/** What the confirmation is about: some frames, or the whole trash. */
interface PurgeRequest {
  /** The frames, or the workspace whose whole trash goes: «Очистити кошик» over a trash bigger than one page. */
  readonly target: readonly FrameId[] | { readonly all: WorkspaceId };
  /** How many frames it names. */
  readonly count: number;
  /** More than `count` exist (the trash is bigger than a page): the question says «N+». */
  readonly more: boolean;
  /** The other versions that go with a trashed card's tile: the question says them, as the trash's toast does. */
  readonly versions: number;
  /** The frames are live (Shift): the call carries `active`, and the studio trashes them first. */
  readonly active: boolean;
  /** One card's version alone (the viewer's history). */
  readonly versionOnly: boolean;
  /** «Очистити кошик»: the frames are the ones the trash counted, so the frames the studio refuses are left and the others go. */
  readonly emptyTrash: boolean;
}

/** What `ask` is told besides the frames: live ones (`active`), or one version alone (`versionOnly`). */
interface AskOptions {
  active?: true;
  versionOnly?: true;
}

/** The question the confirm asks: «Видалити назавжди 3 кадри?» (the trash is paged, so «100+ кадрів»), «… 1 кадр і 2 версії?». */
function purgeQuestion(count: number, more: boolean, versions: number): string {
  return w().web.features.frameActions.purgeQuestion(
    frameActionWords('purge').label,
    count,
    more,
    versions,
  );
}

/**
 * The one confirmation before frames are deleted for good (ui-controls, the exception to «Undo, not confirm»): `ask`
 * names the frames, `askAll` the whole trash; `open` / `title` drive a `c-confirm`, whose confirm calls `confirm`, which
 * runs `purge` once. A request is kept after the dialog closes, so `confirm` can read what was asked.
 */
export function usePurgeConfirm(purge: PurgeFrames) {
  const open = ref(false);
  const request = ref<PurgeRequest | null>(null);

  const title = computed(() =>
    request.value === null
      ? ''
      : purgeQuestion(request.value.count, request.value.more, request.value.versions),
  );

  /** Asks about these frames; `versions` are the other versions that go with them (`useVersionsWith`), said in the question. */
  function ask(
    ids: readonly FrameId[],
    versions = 0,
    { active, versionOnly }: AskOptions = {},
  ): void {
    if (ids.length > 0) {
      request.value = {
        target: [...ids],
        count: ids.length,
        more: false,
        versions,
        active: active === true,
        versionOnly: versionOnly === true,
        emptyTrash: false,
      };
      open.value = true;
    }
  }

  /**
   * Asks about the whole trash of `workspaceId`: `ids` are the frames the user was told about (the «Кошик» row's count), `more`
   * that the trash has more. Confirmed, exactly these frames go (a frame an agent trashed meanwhile stays); only a trash bigger
   * than the counted page asks the server for `all` of that workspace, and then the question says «N+».
   */
  function askAll(
    workspaceId: WorkspaceId,
    ids: readonly FrameId[],
    more: boolean,
    versions = 0,
  ): void {
    if (ids.length > 0) {
      request.value = {
        target: more ? { all: workspaceId } : [...ids],
        count: ids.length,
        more,
        versions,
        active: false,
        versionOnly: false,
        emptyTrash: true,
      };
      open.value = true;
    }
  }

  /** Deletes what was asked; «Очистити кошик» leaves the frames the studio refuses (`leaveRefused`) and names them. */
  function confirm(): Promise<void> {
    const asked = request.value;
    request.value = null;
    if (asked === null) {
      return Promise.resolve();
    }
    const { target, active, versionOnly, emptyTrash } = asked;
    const input: FramesPurgeInput =
      'all' in target
        ? { all: true, workspaceId: target.all }
        : {
            ids: [...target],
            ...(versionOnly ? { versionOnly: true } : {}),
            ...(active ? { active: true as const } : {}),
          };
    return emptyTrash && 'ids' in input ? purge(input, { leaveRefused: true }) : purge(input);
  }

  return { open, title, ask, askAll, confirm };
}
