import { anchorOf, placementOf } from '@onart/contracts';

import { conflictRefusal, placeBlock } from '../../system/index.ts';
import { markedFrame, needFrame, refuseInactive } from './frame-lookup.ts';

import type { FrameRepository } from './ports.ts';
import type { EventBus } from '../../events/index.ts';
import type { Frame, FrameId, FramesOrderInput } from '@onart/contracts';

/** The placement of `input` with its anchor replaced by `anchorId` (the anchor's card main). */
const placementAt = (input: FramesOrderInput, anchorId: FrameId | undefined) => {
  const placement = placementOf(input);
  return anchorId === undefined
    ? placement
    : 'before' in placement
      ? { before: anchorId }
      : { after: anchorId };
};

/** What `frames.order` needs. */
export interface OrderFramesDeps {
  frames: FrameRepository;
  /** Gets `frames.reordered`. */
  bus: EventBus;
}

/**
 * The frames `frames.order` names (the block, then the anchor), checked before anything is written.
 * @throws {AppError} `NOT_FOUND` for an unknown id, `CONFLICT` (`mixed-projects`) for frames of several projects,
 * `INVALID_INPUT` for a frame that is not active (an anchor in the block is `placeBlock`'s `INVALID_INPUT`, before any write).
 */
const checked = (frames: FrameRepository, input: FramesOrderInput) => {
  const anchorId = anchorOf(placementOf(input));
  // a version stands for its card's main, the row that holds the place
  const block = [...new Set(input.frameIds)].map((id) =>
    markedFrame(frames, needFrame(frames, id)),
  );
  const anchor =
    anchorId === undefined ? undefined : markedFrame(frames, needFrame(frames, anchorId));
  const named = anchor === undefined ? block : [...block, anchor];
  const projectId = named[0]?.projectId;
  if (named.some((frame) => frame.projectId !== projectId)) {
    throw conflictRefusal('mixed-projects', 'Frames of several projects have no common order', {
      ids: named.map((frame) => frame.id),
    });
  }
  refuseInactive(named, 'only active frames have a place');
  return {
    projectId,
    ids: [...new Set(block.map((frame) => frame.id))],
    placement: placementAt(input, anchor?.id),
  };
};

/**
 * Builds the body of `frames.order`: puts the frames of one project first, last, or before / after
 * an anchor of the project in its own order (`placeBlock`), writes only the positions that change and announces
 * `frames.reordered` when something did. The read and the write have no `await` between them, and the caller runs it
 * under the frame actions' lock, so no other writer takes a position in between. Returns the frames as they are now,
 * in request order.
 * @throws {AppError} `NOT_FOUND`, `CONFLICT` (`mixed-projects`) and `INVALID_INPUT` as `checked` says.
 */
export const makeOrderFrames =
  ({ frames, bus }: OrderFramesDeps) =>
  (input: FramesOrderInput): Frame[] => {
    const { projectId, ids, placement } = checked(frames, input);
    if (projectId !== undefined) {
      const writes = placeBlock(frames.listOrder(projectId), ids, placement);
      if (writes.length > 0) {
        frames.setPositions(writes);
        bus.publish({ type: 'frames.reordered', data: { projectId } });
      }
    }
    return input.frameIds.flatMap((id) => frames.findById(id) ?? []);
  };
