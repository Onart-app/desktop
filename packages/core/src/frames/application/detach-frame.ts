import { AppError, cardIdOf, isMainFrame } from '@onart/contracts';

import { takesMain } from '../domain/card-main.ts';
import { conflictRefusal } from '../../system/index.ts';
import { heirOf } from './card-acts.ts';
import { placeAfterOriginal } from './duplicate-frames.ts';
import { markedFrame, needFrame } from './frame-lookup.ts';
import { handingOver } from './set-main.ts';

import type { FrameRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { IdGen } from '../../system/index.ts';
import type { Author, FrameId, FramesChanged } from '@onart/contracts';

/** What `frames.detach` needs. */
export interface DetachFrameDeps {
  frames: FrameRepository;
  bus: EventBus;
  /** Makes the id of the card the frame takes. */
  ids: IdGen;
}

/** Input of `makeDetachFrame`: the version to release, and who asks (`user` when absent). */
interface DetachFrameInput {
  readonly id: FrameId;
  readonly author?: Author | undefined;
}

/** Answers `frames.detach`: the frame as the main of its own card (one item). */
export type DetachFrame = (input: DetachFrameInput) => Promise<FramesChanged>;

/**
 * Builds `frames.detach`: the active row `id` leaves its card and becomes the main of a card of its own, clean of marks, standing
 * right after its old card in the project's own order. No file moves: the frame keeps its id, files, sidecar and `parentId`;
 * only its card and its place change. When `id` is the main of its card, the card's marks and place pass first to
 * its base if that is an active row, else to the newest active row (`heirOf`, `passMainTo`; `frame.mainChanged`), so the card
 * it leaves keeps an active main; a failure after that hands the card back. Journals nothing. Announces `frame.updated`
 * (with the frame) and `frames.reordered` after the writes. The caller runs it under the frame actions' lock.
 * @throws {AppError} `NOT_FOUND` for an unknown frame; `INVALID_INPUT` for a frame that is not active or has no other active row in its
 * card (it is an image of its own already); `CONFLICT` (`details.reason: 'user-card'`) for an agent on a card that holds a row of the
 * user's.
 */
export const makeDetachFrame =
  (deps: DetachFrameDeps): DetachFrame =>
  async ({ id, author = 'user' }) => {
    const { frames, bus } = deps;
    const frame = needFrame(frames, id);
    const rows = frames.versionsOf(cardIdOf(frame));
    if (frame.status !== 'active' || rows.filter((row) => row.status === 'active').length < 2) {
      throw new AppError(
        'INVALID_INPUT',
        `Frame ${id} is ${frame.status === 'active' ? 'the only active row of its card' : frame.status}: only one of several active rows leaves its card`,
        { details: { id, status: frame.status } },
      );
    }
    if (!takesMain(author, rows)) {
      throw conflictRefusal(
        'user-card',
        `Card ${cardIdOf(frame)} is the user's: an agent leaves the history of it as it is`,
        { id, cardId: cardIdOf(frame) },
      );
    }
    const heir = isMainFrame(frame) ? heirOf(rows, frame, new Set()) : undefined;
    const anchorId = (heir ?? markedFrame(frames, frame)).id;
    const card = deps.ids.next('card');
    const detached = await handingOver(deps, { id, heir: heir?.id }, () => {
      frames.leaveCard(id, card);
      const row = needFrame(frames, id);
      if (anchorId !== id) {
        placeAfterOriginal(frames, { source: needFrame(frames, anchorId), row });
      }
      return Promise.resolve(row);
    });
    bus.publish({ type: 'frame.updated', data: { ids: [id], frames: [detached] } });
    bus.publish({ type: 'frames.reordered', data: { projectId: detached.projectId } });
    return { items: [detached] };
  };
