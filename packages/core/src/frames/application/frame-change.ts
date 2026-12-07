import { AppError, COMMENT_MAX_LENGTH, isMainFrame } from '@onart/contracts';

import { markedFrame } from './frame-lookup.ts';

import type { EventBus } from '../../events/index.ts';
import type { Clock } from '../../system/index.ts';
import type { FrameRepository, PickJournal } from './ports.ts';
import type { Frame, FrameId, PickAction, Vote } from '@onart/contracts';

/**
 * One frame's next state for the actions' shared loop (`makeApply`), or `undefined` when nothing changes.
 * `action` is the journal entry the change makes (`pick.changed`); a change without one is not journaled (a move
 * between projects). `comment` is the new text of a `comment` action (`null`: deleted). `rowWritten` says
 * the change already wrote the index row itself (a relocation does, so a failure can undo its files), so the loop
 * must not `update` it again.
 */
export type Change =
  | {
      readonly next: Frame;
      readonly action?: PickAction | undefined;
      readonly comment?: string | null;
      readonly rowWritten?: true;
    }
  | undefined;

/**
 * How the actions' shared loop (`makeApply`) runs: `mainFirst` writes a card's main before its versions (a restore; the other
 * acts write it last), `report` names the frames it answers for (default: all it was given), `carry` puts the changed frames into the
 * `frame.updated` event: only for an act that changes marks on rows and nothing of the cards' make-up (a vote, a star, a comment), since
 * a listener patches those rows in place and reads nothing else.
 */
export interface ApplyOptions {
  readonly mainFirst?: boolean;
  readonly carry?: boolean;
  readonly report?: readonly FrameId[];
}

/**
 * The change `frames.vote` makes to one frame: the vote put on it (`like`, `dislike`) or cleared (`null`), journaled
 * as `like`, `dislike` or `clear`; `undefined` when the frame already has that vote.
 */
export const voteChange = (frame: Frame, vote: Vote | null): Change =>
  (frame.vote ?? null) === vote
    ? undefined
    : { next: { ...frame, vote: vote ?? undefined }, action: vote ?? 'clear' };

/**
 * The change `frames.favorite` makes to each frame (for the shared loop): «Обране» put on it or taken off; `undefined` when
 * it already is so. It has no `action`: a favourite is no pick, so it is not journaled.
 */
export const favoriteChange =
  (favorite: boolean) =>
  (frame: Frame): Promise<Change> =>
    Promise.resolve(
      (frame.favorite ?? false) === favorite
        ? undefined
        : { next: { ...frame, favorite: favorite ? true : undefined } },
    );

/**
 * Journals a frame deleted for good and announces it (`pick.changed`). Deleting is the user's own action
 * (`frames.purge` is PC-only), so the author is `user`.
 */
export const journalPurge = (
  { journal, bus, clock }: { journal: PickJournal; bus: EventBus; clock: Clock },
  frame: Frame,
): void => {
  const entry = journal.append({
    frameId: frame.id,
    threadId: frame.threadId,
    action: 'purge',
    author: 'user',
    at: clock.now().toISOString(),
  });
  bus.publish({ type: 'pick.changed', data: entry });
};

/** A comment as stored: trimmed, and `null` when nothing is left. @throws {AppError} `INVALID_INPUT` over the length limit. */
export const normalizeComment = (comment: string | null): string | null => {
  const text = (comment ?? '').trim();
  if (text.length > COMMENT_MAX_LENGTH) {
    throw new AppError(
      'INVALID_INPUT',
      `A comment is at most ${String(COMMENT_MAX_LENGTH)} characters, this one has ${String(text.length)}`,
      { details: { length: text.length, max: COMMENT_MAX_LENGTH } },
    );
  }
  return text === '' ? null : text;
};

/**
 * `current` in the order an act writes it. The cards go lowest place first (a version stands for its card's main, the row that holds
 * the place), so a block that takes the first place of a project keeps its own order. Inside a card the main goes last, or first with
 * `mainFirst` (a restore): a failure midway then leaves a card with a main, and the retry finishes it.
 */
export const lowestFirstOf = (
  frames: FrameRepository,
  current: readonly Frame[],
  mainFirst = false,
): Frame[] => {
  const mains = new Map(current.map((frame) => [frame.id, markedFrame(frames, frame).id]));
  const rank = new Map(
    frames.inPositionOrder([...new Set(mains.values())]).map((id, at) => [id, at]),
  );
  const cardRank = (frame: Frame): number => rank.get(mains.get(frame.id) ?? frame.id) ?? 0;
  const turn = (frame: Frame): number => (isMainFrame(frame) === mainFirst ? 0 : 1);
  return current.toSorted((a, b) => cardRank(a) - cardRank(b) || turn(a) - turn(b));
};
