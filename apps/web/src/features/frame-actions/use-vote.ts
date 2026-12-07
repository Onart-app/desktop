import { w } from '../../shared/i18n/index.ts';
import { useQueryClient } from '@tanstack/vue-query';

import {
  framesDetail,
  invalidateFrames,
  markedFrame,
  putChangedFrames,
} from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { chunks, framesWord, recordAct, swapFlips } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';

import type { FrameId, Vote } from '@onart/contracts';

/**
 * The vote that pressing `kind` puts on frames that carry `current`: `kind` itself, or `null` (the vote is cleared) when
 * every one of them has it already. Each of the two votes is a toggle, and on a mixed selection it sets all.
 */
export function nextVote(kind: Vote, current: readonly (Vote | undefined)[]): Vote | null {
  return current.length > 0 && current.every((vote) => vote === kind) ? null : kind;
}

/** Frames that had the same vote, to be given it back in one call. */
export interface VoteGroup {
  vote: Vote | null;
  ids: FrameId[];
}

/** `before` (each frame with the vote it had) grouped by that vote (none is `null`), in order of first appearance: what an undo sends back. */
export function votesToRestore(
  before: readonly (readonly [id: FrameId, vote: Vote | undefined])[],
): VoteGroup[] {
  const groups = new Map<Vote | null, FrameId[]>();
  for (const [id, vote] of before) {
    const ids = groups.get(vote ?? null);
    if (ids === undefined) {
      groups.set(vote ?? null, [id]);
    } else {
      ids.push(id);
    }
  }
  return [...groups].map(([vote, ids]) => ({ vote, ids }));
}

/** The toast of a vote that takes frames off the screen: a fact in a few words (`Скасувати` is the toast's own button). */
export function hiddenText(count: number): string {
  return w().web.features.frameActions.hidden(framesWord(count));
}

/** The row of a vote: «Кадр: подобається», «3 кадри: не подобається», «Кадр: голос знято» (a vote the view hides has `hiddenText` instead). */
function voteText(vote: Vote | null, count: number): string {
  const frames = framesWord(count);
  if (vote === 'like') {
    return w().web.features.frameActions.voteLike(frames);
  }
  return vote === 'dislike'
    ? w().web.features.frameActions.voteDislike(frames)
    : w().web.features.frameActions.voteCleared(frames);
}

/**
 * The user's two votes on frames, shared by the gallery and the preview: `like` and `dislike` toggle the
 * vote on `ids` through `frames.vote` (`voteOf` says what each frame carries now), and the cached lists and the
 * open frame follow at once. A vote marks the frame and, where the gallery still lists it (in «Усі» every vote does), leaves it
 * on the screen: the filled thumb is the whole feedback. Only when the view takes the frame off the screen once it carries that
 * vote (`hidesVote`: a dislike under «Без дизлайкнутих», a like or a cleared vote under «Лише вподобані») does its toast say so
 * and offer «Скасувати», which gives every frame the vote it had before; any other vote shows itself (the thumb fills or
 * empties) and says nothing. Every vote is a row of the action history either way: its
 * undo swaps (it reads the votes that stand, on each card's main, and writes the ones the act replaced; its redo writes what it
 * read). A failure is a short toast. Call it in `setup`.
 */
export function useVote(
  voteOf: (id: FrameId) => Vote | undefined,
  hidesVote?: (vote: Vote | null) => boolean,
) {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();

  /** Sends one `frames.vote` and puts the answer into the cached lists and the open frames. */
  async function send(ids: readonly FrameId[], vote: Vote | null): Promise<void> {
    for (const part of chunks(ids)) {
      const changed = await client.frames.vote({ ids: part, vote });
      putChangedFrames(queryClient, orpc, changed.items);
    }
  }

  /** Gives every frame the vote it is paired with; the lists are refetched, since a frame a dislike took out of them comes back. */
  async function put(votes: readonly (readonly [FrameId, Vote | undefined])[]): Promise<void> {
    for (const group of votesToRestore(votes)) {
      await send(group.ids, group.vote);
    }
    await invalidateFrames(queryClient, orpc);
  }

  /** The votes that stand now, read from the studio on each card's main (marks live there). */
  function read(ids: readonly FrameId[]): Promise<(readonly [FrameId, Vote | undefined])[]> {
    return Promise.all(ids.map(async (id) => [id, (await markedFrame(client, id)).vote] as const));
  }

  /** Records the vote just sent: with the toast when the view hid the frames, else as a row alone. */
  function record(
    ids: readonly FrameId[],
    before: readonly (readonly [FrameId, Vote | undefined])[],
    vote: Vote | null,
    hides: boolean,
  ): void {
    const flips = swapFlips(before, { read: () => read(ids), write: put });
    const detail = framesDetail(queryClient, orpc, ids);
    if (hides) {
      showToast({ text: hiddenText(ids.length), detail, frames: ids, ...flips });
    } else {
      recordAct({ label: voteText(vote, ids.length), detail, frames: ids, ...flips });
    }
  }

  async function toggle(ids: readonly FrameId[], kind: Vote): Promise<void> {
    const before = ids.map((id) => [id, voteOf(id)] as const);
    const vote = nextVote(
      kind,
      before.map(([, current]) => current),
    );
    try {
      await send(ids, vote);
    } catch {
      showToast({ text: w().web.features.frameActions.markFailed, failed: true });
      return;
    }
    record(ids, before, vote, hidesVote?.(vote) === true);
  }

  return {
    like: (ids: readonly FrameId[]): Promise<void> => toggle(ids, 'like'),
    dislike: (ids: readonly FrameId[]): Promise<void> => toggle(ids, 'dislike'),
  };
}
