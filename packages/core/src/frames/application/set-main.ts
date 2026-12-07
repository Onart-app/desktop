import { AppError, cardIdOf, isMainFrame } from '@onart/contracts';

import { takesMain } from '../domain/card-main.ts';
import { needFrame } from './frame-lookup.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { FrameRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { Author, Frame, FrameId, FrameVersions } from '@onart/contracts';

/** What `frames.setMain` needs. */
export interface SetMainDeps {
  frames: Pick<FrameRepository, 'findById' | 'versionsOf' | 'setMain'>;
  bus: EventBus;
}

/** Input of `makeSetMain`: the version to show, and who asks (`user` when absent). */
interface SetMainInput {
  readonly id: FrameId;
  readonly author?: Author | undefined;
}

/** Answers `frames.setMain`: the card's main as it is now. */
export type SetMainFrame = (input: SetMainInput) => Promise<Frame>;

/** Answers `frames.versions`. */
export type ListVersions = (input: { id: FrameId }) => Promise<FrameVersions>;

/**
 * Makes the version `id` the main of its card and announces it (`frame.mainChanged`, after the write): the marks and the place of
 * the old main pass to it, in one transaction of the repository. Asks nobody and checks no status: the acts that take a main out of
 * a card (a trash of the main alone, a delete in the session) pass it on with this; `makeSetMain` is the user's and the agents'
 * way. A version that is the main already changes nothing and announces nothing.
 * @throws {AppError} `NOT_FOUND` for an unknown frame.
 */
export const passMainTo = ({ frames, bus }: SetMainDeps, id: FrameId): Frame => {
  const previousId = frames.setMain(id);
  const next = needFrame(frames, id);
  if (previousId !== id) {
    bus.publish({
      type: 'frame.mainChanged',
      data: { cardId: cardIdOf(next), projectId: next.projectId, main: next, previousId },
    });
  }
  return next;
};

/**
 * Runs `work`, the going of the main `id` (its trash or its delete), after the card is handed to `heir` (`passMainTo`), so the
 * card never lacks a main; with no heir it just runs. When `work` fails the card is handed back and the failure passed on, so the
 * retry starts from the card as it was.
 */
export const handingOver = async <T>(
  deps: SetMainDeps,
  { id, heir }: { readonly id: FrameId; readonly heir: FrameId | undefined },
  work: () => Promise<T>,
): Promise<T> => {
  if (heir === undefined) {
    return work();
  }
  passMainTo(deps, heir);
  try {
    return await work();
  } catch (error) {
    try {
      passMainTo(deps, id);
    } catch {
      // best effort: the failure of `work` is what the caller hears; a main that cannot be handed back stays with its heir
    }
    throw error;
  }
};

/**
 * Builds `frames.setMain`: the active version `id` becomes the main of its card, and the marks and the place of the
 * old main pass to it (`passMainTo`; no journal row, as the user changed nothing). A version that is the main already changes
 * nothing and publishes nothing. The caller runs it under the frame actions' lock (`FrameActions.setMainFrame` does).
 * @throws {AppError} `NOT_FOUND` for an unknown frame; `INVALID_INPUT` for a frame that is not active; `CONFLICT`
 * (`details.reason: 'user-card'`) for an agent on a card that holds a row of the user's.
 */
export const makeSetMain =
  (deps: SetMainDeps): SetMainFrame =>
  ({ id, author = 'user' }) =>
    Promise.try(() => {
      const frame = needFrame(deps.frames, id);
      if (frame.status !== 'active') {
        throw new AppError(
          'INVALID_INPUT',
          `Frame ${id} is ${frame.status}: only an active version can be the main`,
          {
            details: { id, status: frame.status },
          },
        );
      }
      if (isMainFrame(frame)) {
        return frame;
      }
      const cardId = cardIdOf(frame);
      if (!takesMain(author, deps.frames.versionsOf(cardId))) {
        throw conflictRefusal(
          'user-card',
          `Card ${cardId} is the user's: an agent adds versions to the history, the user picks the one he sees`,
          { id, cardId },
        );
      }
      return passMainTo(deps, id);
    });

/**
 * Builds `frames.versions`: the card of the frame asked for and every row of it, oldest first, trashed and purged
 * ones included.
 * @throws {AppError} `NOT_FOUND` for an unknown frame.
 */
export const makeListVersions =
  ({ frames }: { frames: Pick<FrameRepository, 'findById' | 'versionsOf'> }): ListVersions =>
  ({ id }) =>
    Promise.try(() => {
      const cardId = cardIdOf(needFrame(frames, id));
      return { cardId, items: frames.versionsOf(cardId) };
    });
