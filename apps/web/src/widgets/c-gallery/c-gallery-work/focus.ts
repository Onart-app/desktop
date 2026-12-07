import type { JobId } from '@onart/contracts';

/** How much of the focus layer's blur a frame has left, and the frame in front it was counted for. */
export interface Focus {
  frame: JobId;
  /** 1 at the start (the table's full blur), 0 at the end (none): the share of the blur still on. */
  left: number;
}

/**
 * The blur of the forming picture after a report. It is the share of the table's full blur that is left, `1 − progress`: all of it
 * before the engine counts, half at the middle, none at the end. It only falls while one frame is in front: a report with no count,
 * or with a lower one, keeps the last value; a new frame in front starts from the full blur again.
 */
export function nextFocus(previous: Focus | null, frame: JobId, progress: number | null): Focus {
  const now = progress === null ? 1 : 1 - Math.min(1, Math.max(0, progress));
  if (previous?.frame !== frame) {
    return { frame, left: now };
  }
  return previous.left <= now ? previous : { frame, left: now };
}
