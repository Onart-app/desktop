import { cardIdOf, isMainFrame } from '@onart/contracts';

import { inQueueOrder } from '../../entities/frame/index.ts';
import { batchCells } from './preview-history.ts';

import type { Size } from '../../shared/ui/index.ts';
import type { CardId, Frame, Job } from '@onart/contracts';

/** What the viewer shows of a card whose first frame has not landed. */
export interface MakingView {
  /** The live preview of the step in progress, from the job that draws; null while none does (or the engine has no preview yet). */
  previewUrl: string | null;
  /** The size of the frames the request makes (core's size for the job in front), or undefined while no job is known. */
  size: Size | undefined;
}

/**
 * The stage of a card in the making: the live preview of the seed that draws, at the size its frame will have. The picture is the
 * server's preview as the gallery's tile draws it; no state, count or line is laid over it (the history row says them).
 */
export function makingView(jobs: readonly Job[]): MakingView {
  const settled = inQueueOrder(jobs)[0]?.settled;
  return {
    previewUrl: batchCells(0, jobs).find((cell) => cell.kind === 'drawing')?.previewUrl ?? null,
    size: settled === undefined ? undefined : { width: settled.width, height: settled.height },
  };
}

/**
 * The main of the card `cardId` among `frames` (what a request of the card's seeds has made so far), or undefined while none has landed:
 * the viewer then goes on showing the card in the making; once there is one it opens that frame in its place.
 */
export function landedMain(frames: readonly Frame[], cardId: CardId): Frame | undefined {
  return frames.find(
    (frame) => cardIdOf(frame) === cardId && frame.status === 'active' && isMainFrame(frame),
  );
}
