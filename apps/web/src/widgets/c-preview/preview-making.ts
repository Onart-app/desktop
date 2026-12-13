import { cardIdOf, isMainFrame } from '@onart/contracts';

import { inQueueOrder } from '../../entities/frame/index.ts';
import { FRAME_ACTION_IDS } from '../../features/frame-actions/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { batchCells } from './preview-history.ts';

import type { ActRefusals, FrameActionId } from '../../features/frame-actions/index.ts';
import type { Size } from '../../shared/ui/index.ts';
import type { CardId, Frame, Job } from '@onart/contracts';

/** What the viewer shows of a version that is being drawn: a card whose first frame has not landed, or a version of a card that has some. */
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

/** The stage of one version in the making, the job `job` (a seed of the card's request, or an edit): its live preview at its frame's size. */
export function watchedView(job: Job): MakingView {
  return makingView([job]);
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

/** The acts of the card's marks: they are the main's, so a version in the making keeps them. */
const MARKS: readonly FrameActionId[] = ['like', 'dislike', 'favorite', 'comment'];

/**
 * The refusals that stand while the stage shows a version in the making: every frame act but the marks is refused with «Кадр ще створюється»,
 * so the menus draw them disabled and their keys stay dead.
 */
export function makingRefusals(): ActRefusals {
  const word = w().web.widgets.cPreview.refusal.stillMaking;
  return Object.fromEntries(
    FRAME_ACTION_IDS.filter((id) => !MARKS.includes(id)).map((id) => [
      id,
      { meta: word, line: word },
    ]),
  );
}
