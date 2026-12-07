import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import {
  framesDetail,
  invalidateFrames,
  markedFrame,
  putChangedFrames,
} from '../../entities/frame/index.ts';
import { useInFavorites } from '../../entities/project/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { chunks, framesWord, recordAct, swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { FrameId } from '@onart/contracts';

/** Each frame with whether it is in «Обране». */
type Stars = readonly (readonly [FrameId, boolean])[];

/**
 * The state that pressing «Додати в обране» / «Прибрати з обраного» puts on frames that carry `current`:
 * `false` (take them out) when every one of them is in «Обране» already, else `true` (a mixed selection puts all in).
 */
export function nextFavorite(current: readonly boolean[]): boolean {
  return !(current.length > 0 && current.every(Boolean));
}

/** The toast of an unfavourite that is hard to see or to repeat: a fact in a few words (`Скасувати` is the toast's own button). */
function unfavoritedText(count: number): string {
  return count === 1
    ? w().web.features.frameActions.unfavorited
    : w().web.features.frameActions.unfavoritedCount(count);
}

/** The row of frames put in «Обране»: «Кадр додано в обране», «3 кадри додано в обране». */
function favoritedText(count: number): string {
  return w().web.features.frameActions.favorited(framesWord(count));
}

/**
 * The user's star on frames, shared by the gallery and the preview: a toggle on `ids` through `frames.favorite` (`favoriteOf`
 * says what each frame carries now); the cached lists and the open frame follow at once. The star fills or empties, which
 * is the whole feedback, except where taking frames out leaves no star to see — inside the «Обране» view the frames leave
 * the screen, and a selection takes several at once: then the toast says so and offers «Скасувати» (ui-controls: undo, not
 * confirm), which puts the stars back. Every toggle is a row of the action history either way: its undo swaps (it reads the stars
 * that stand, on each card's main, and writes the ones the act replaced; its redo writes what it read). A failure is a short toast.
 * Call it in `setup`.
 */
export function useFavorite(favoriteOf: (id: FrameId) => boolean) {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const inFavorites = useInFavorites();

  /** Sends one `frames.favorite` and puts the answer into the cached lists and the open frames. */
  async function send(ids: readonly FrameId[], favorite: boolean): Promise<void> {
    for (const part of chunks(ids)) {
      const changed = await client.frames.favorite({ ids: part, favorite });
      putChangedFrames(queryClient, orpc, changed.items);
    }
  }

  /** Puts each frame's star as paired, one call per state; the lists are refetched, since the frames the view dropped come back. */
  async function put(stars: Stars): Promise<void> {
    for (const favorite of [true, false]) {
      const ids = stars.filter(([, star]) => star === favorite).map(([id]) => id);
      if (ids.length > 0) {
        await send(ids, favorite);
      }
    }
    await invalidateFrames(queryClient, orpc);
  }

  /** The stars that stand now, read from the studio on each card's main (marks live there). */
  function read(ids: readonly FrameId[]): Promise<Stars> {
    return Promise.all(
      ids.map(async (id) => [id, (await markedFrame(client, id)).favorite === true] as const),
    );
  }

  /** Records the toggle just sent: with the toast when taking stars off leaves nothing to see, else as a row alone. */
  function record(ids: readonly FrameId[], before: Stars, favorite: boolean, said: boolean): void {
    const flips = swapFlips(before, { read: () => read(ids), write: put });
    const detail = framesDetail(queryClient, orpc, ids);
    if (said) {
      const text = favorite ? favoritedText(ids.length) : unfavoritedText(ids.length);
      showToast({ text, detail, frames: ids, ...flips });
    } else if (!favorite && (ids.length > 1 || inFavorites())) {
      showToast({ text: unfavoritedText(ids.length), detail, frames: ids, ...flips });
    } else {
      recordAct({
        label: favorite ? favoritedText(ids.length) : unfavoritedText(ids.length),
        detail,
        frames: ids,
        ...flips,
      });
    }
  }

  /**
   * Toggles the star on `ids`. `said` asks for a toast with «Скасувати» even when the star is in plain sight: frames dropped on
   * «Обране» are not on screen, so the toast is the only answer.
   */
  return async function toggle(ids: readonly FrameId[], said = false): Promise<void> {
    const before = ids.map((id) => [id, favoriteOf(id)] as const);
    const favorite = nextFavorite(before.map(([, star]) => star));
    try {
      await send(ids, favorite);
    } catch {
      showToast({ text: w().web.features.frameActions.markFailed, failed: true });
      return;
    }
    record(ids, before, favorite, said);
  };
}
