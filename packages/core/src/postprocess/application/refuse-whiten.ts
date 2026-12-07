import { DOOR_REFUSAL } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';

import type { EventBus } from '../../events/index.ts';
import type { FrameRepository } from '../../frames/index.ts';
import type { AppError, Frame, Ground, PostProcessRequest } from '@onart/contracts';

/** What the whiten check reads and writes. */
export interface WhitenCheckDeps {
  frames: Pick<FrameRepository, 'update'>;
  bus: EventBus;
  /**
   * Reads the ground of a frame filed before the fact was kept (its picture's edge): a whiten of such a frame learns it here, stores it
   * and refuses when nothing would change. Without it a frame with no fact is whitened as it always was.
   */
  groundOf?: ((frame: Frame) => Promise<Ground>) | undefined;
}

/**
 * Refuses a whiten that would change nothing: a frame a whiten made, or one whose ground is not near white. A frame filed before the
 * ground was kept is read here (`groundOf`) and the fact stored (and announced: `frame.updated`), so the refusal is the only thing a refused press leaves behind.
 * @throws {AppError} `CONFLICT` with `details { reason: 'nothing-to-whiten', ground: 'white-already' | 'not-white' }`.
 */
export const refuseNothingToWhiten = async (
  deps: WhitenCheckDeps,
  request: PostProcessRequest,
  frame: Frame,
): Promise<void> => {
  if (request.kind !== 'whiten') {
    return;
  }
  const refuse = (ground: 'white-already' | 'not-white'): AppError =>
    conflictRefusal(DOOR_REFUSAL.nothingToWhiten, `Whitening ${frame.id} would change nothing`, {
      frameId: frame.id,
      ground,
    });
  if (frame.mode === 'whiten') {
    throw refuse('white-already');
  }
  let { ground } = frame;
  if (ground === undefined && deps.groundOf !== undefined) {
    ground = await deps.groundOf(frame);
    deps.frames.update({ ...frame, ground });
    deps.bus.publish({ type: 'frame.updated', data: { ids: [frame.id] } });
  }
  if (ground === 'other') {
    throw refuse('not-white');
  }
};
