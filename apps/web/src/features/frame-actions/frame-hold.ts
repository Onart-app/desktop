import { w } from '../../shared/i18n/index.ts';

import type { FrameActionId } from './frame-action-id.ts';

/**
 * Why the studio would refuse to write to a frame now: the gallery is moving to another drive (`moving`: it holds every write), or a job that
 * waits or runs reads the frame (`in-use`: a ref, the init image, the mask, a procedure's source).
 */
export type FrameHold = 'moving' | 'in-use';

/** The reason a refused control gives, by hold: what happened (the second line of its tooltip in the viewer). */
export const HOLD_WORDS: Readonly<Record<FrameHold, string>> = {
  // getters: read at each use, so a switch of language reaches the viewer's reasons
  get moving(): string {
    return w().web.features.frameActions.holdMoving;
  },
  get 'in-use'(): string {
    return w().web.features.frameActions.holdInUse;
  },
};

/** The acts a job reading the frame blocks: the frame would leave from under the job. */
const WHILE_IN_USE: readonly FrameActionId[] = ['trash', 'move', 'purge'];

/** The acts a gallery move blocks: every write to a frame (a copy or a cut of it too). */
const WHILE_MOVING: readonly FrameActionId[] = [...WHILE_IN_USE, 'duplicate', 'crop'];

const BLOCKED: Readonly<Record<FrameHold, readonly FrameActionId[]>> = {
  moving: WHILE_MOVING,
  'in-use': WHILE_IN_USE,
};

/** The acts `hold` blocks (none for null). */
export function heldActions(hold: FrameHold | null | undefined): readonly string[] {
  return hold === null || hold === undefined ? [] : BLOCKED[hold];
}

/** What holds the frames now, or null: a move of the gallery comes first, since it ends on its own and says why every act waits. */
export function holdOf(facts: { moving: boolean; inUse: boolean }): FrameHold | null {
  if (facts.moving) {
    return 'moving';
  }
  return facts.inUse ? 'in-use' : null;
}

/** Whether `action` is blocked while `hold` stands (null: nothing holds). */
export function isHeld(action: string, hold: FrameHold | null | undefined): boolean {
  return heldActions(hold).includes(action);
}
