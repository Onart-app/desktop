import { w } from '../../shared/i18n/index.ts';
import { MAX_FRAMES_PER_CALL } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';

import {
  applyFrameChanges,
  framesDetail,
  invalidateFrames,
  useFrameStore,
} from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { allSettledBounded, chunks, framesWord } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { isFrameInUse, trashFailureToast, trashFlip, trashPartialText } from './frame-refusal.ts';
import { useVersionsWith } from './use-versions-with.ts';

import type { FrameId, ProjectId } from '@onart/contracts';
import type { Tally } from '../../shared/ui/index.ts';

/** What a trash adds to the toast of the trashes before it: «Кадр у кошику», then «2 кадри у кошику». */
function trashTally(count: number): Tally {
  return {
    kind: 'trash',
    count,
    say: (total) => w().web.features.frameActions.inTrashFrames(framesWord(total)),
  };
}

/** How many frames a failed batch trash reads back at once (a batch is up to 500). */
const READS_AT_ONCE = 8;

/**
 * `frames.trash` of `ids` with the lists following at once, rethrowing a refusal: the call under «У кошик» and the redo of its row, and
 * the undo of a restore (an act that is not the first run tells its failure through the history). Call it in `setup`.
 */
export function useTrashCall(): (ids: readonly FrameId[]) => Promise<void> {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  return async (ids) => {
    // the contract caps a call at 500 ids
    for (const part of chunks(ids)) {
      const changed = await client.frames.trash({ ids: part });
      applyFrameChanges(queryClient, orpc, changed.items);
    }
  };
}

/** What stood before «У кошик», and who wants to hear of its undo. */
interface Standing {
  /** The frames that were selected. */
  selected: readonly FrameId[];
  /** The frames selected once the trash was done (the cursor moves to the neighbour of what went); set when the toast comes. */
  left: readonly FrameId[];
  /** Called once the undo has brought the frames back. */
  undone: (() => void) | undefined;
}

/** What the toast of a trash tells and keeps: how many other versions went, the frames' detail line, and what stood. */
interface Receipt {
  versions: number;
  detail: string | undefined;
  standing: Standing;
}

/**
 * What the undo of «У кошик» does after the studio has restored the frames (it keeps each one's place): the selection the frames had
 * returns, one act after another of a series undo adding to it, unless the user made a selection of his own since. Call it in `setup`.
 */
function usePutBack(): (went: readonly FrameId[], standing: Standing) => void {
  const store = useFrameStore();
  return (went, standing) => {
    // only frames the gallery shows again: a selection the user cannot see would take his next key (another project is open now)
    const shown = new Set(store.order);
    const back = standing.selected.filter((id) => went.includes(id) && shown.has(id));
    // the selection that stands is ours when the trash left it (the neighbour its cursor moved to) or an earlier undo of the series made it
    const ours = store.selected.every((id) => standing.left.includes(id) || store.putBack.has(id));
    if (back.length > 0 && ours) {
      store.selectPutBack([
        ...new Set([...store.selected.filter((id) => store.putBack.has(id)), ...back]),
      ]);
    }
  };
}

/**
 * «У кошик» through the studio (`frames.trash`): the lists follow at once and a toast offers «Скасувати» (the anonymous session has
 * none: `useTrashOrDiscard`). The studio trashes a batch frame by frame, so a call that failed on one frame may have moved the ones
 * before it: each frame is asked, and the toast says how many of how many went (their «Скасувати» brings them back to their place
 * and selection, its row's redo trashes them again) while the rest stayed; when none went, or the studio refused the whole call (a job
 * reads a frame), the failure's own words. `restore` is the undo (`useApiActions`), which rethrows a failure. The call takes an
 * `undone` that hears of this toast's undo and of no other restore. The call answers, once the studio has, whether any frame went (false:
 * the failure toast has said why). Call it in `setup`.
 */
export function useTrashFrames(
  restore: (ids: readonly FrameId[], projectId?: ProjectId) => Promise<void>,
): (ids: readonly FrameId[], undone?: () => void) => Promise<boolean> {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const versionsWith = useVersionsWith();
  const trashAgain = useTrashCall();
  const putBack = usePutBack();
  const store = useFrameStore();

  /** The frames of `ids` that are in the trash now (a frame that cannot be read counts as not gone). */
  async function trashedAmong(ids: readonly FrameId[]): Promise<FrameId[]> {
    const states = await allSettledBounded(ids, READS_AT_ONCE, (id) => client.frames.get({ id }));
    return states.flatMap((state) =>
      state.status === 'fulfilled' && state.value.status === 'trashed' ? [state.value.id] : [],
    );
  }

  /**
   * The toast of the frames that went, with their undo; all of `total` read as done, also when the call's answer was lost. `versions` is
   * how many other versions went with them: «Кадр і 2 версії у кошику».
   */
  function told(went: readonly FrameId[], total: number, receipt: Receipt): void {
    const { versions, detail, standing } = receipt;
    standing.left = [...store.selected];
    const count = went.length;
    const frames = framesWord(count);
    const done =
      versions > 0
        ? w().web.features.frameActions.inTrashWithVersions(frames, versions)
        : w().web.features.frameActions.inTrashFrames(frames);
    showToast({
      text: count === total ? done : trashPartialText(count, total),
      frames: went,
      detail,
      // Ctrl+Z brings them back: its toast says so, not «Скасовано — Кадр у кошику»
      undone: w().web.features.frameActions.brought(frames),
      // trashes in a row are one toast that counts them all; a toast with versions or a partial count says its own words
      ...(count === total && versions === 0 ? { tally: trashTally(count) } : {}),
      // the series undoes its acts newest first, each by this handle: its frames come back and take their old place
      undo: async () => {
        await restore(went);
        putBack(went, standing);
        standing.undone?.();
      },
      redo: () => trashFlip(went.length, () => trashAgain(went)),
    });
  }

  /** Tells a call that failed; true when some frames went all the same. */
  async function failed(
    error: unknown,
    ids: readonly FrameId[],
    receipt: Receipt,
  ): Promise<boolean> {
    // a refused call took nothing, unless the selection went in several calls and the ones before it did their part
    const whole = isFrameInUse(error) && ids.length <= MAX_FRAMES_PER_CALL;
    const went = ids.length > 1 && !whole ? await trashedAmong(ids) : [];
    if (went.length === 0) {
      showToast(trashFailureToast(error, ids.length));
      return false;
    }
    // the lists catch up with what the studio did before it failed; a refetch that fails changes nothing the toast says
    await invalidateFrames(queryClient, orpc).catch(() => undefined);
    told(went, ids.length, receipt);
    return true;
  }

  return async (ids, undone) => {
    // read before the call: the answer's lists have already moved the frames on
    const receipt: Receipt = {
      versions: versionsWith(ids),
      detail: framesDetail(queryClient, orpc, ids),
      standing: {
        selected: [...store.selected],
        left: [],
        undone,
      },
    };
    try {
      await trashAgain(ids);
      told(ids, ids.length, receipt);
      return true;
    } catch (error) {
      return failed(error, ids, receipt);
    }
  };
}
