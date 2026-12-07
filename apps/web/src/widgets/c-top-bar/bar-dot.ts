import { queueHasWork } from '@onart/contracts';

import type { QueueStatus } from '@onart/contracts';

/**
 * The dot by a bar icon that says what its list is doing without a word: `moving` lit while work really moves, `standing` blinking while work is
 * listed but nothing moves (a pause, a held GPU lane, a model or the engine on its way, maintenance), `failed` in the danger tone while the
 * only thing left is a failure, `finished` grey while the list holds only finished records, `news` white while the list holds only
 * notices he has not read. Null draws no dot.
 */
export type BarDot = 'moving' | 'standing' | 'failed' | 'finished' | 'news' | null;

/** How long work must stand before the dot blinks, in ms: a job that has just started always waits a moment for the lane. */
export const STAND_GRACE_MS = 1500;

/** What the queue's dot reads: the queue as the studio sends it and the records of finished jobs. */
export interface QueueDotInput {
  /** The queue at a glance (`system.status`); undefined while it is not read. */
  queue: QueueStatus | undefined;
  /** How many finished jobs the list holds, and how many of them failed. */
  finished: { count: number; failed: number };
}

/**
 * The queue's dot. Work in the list (a job or a call to the local LLM) moves while a job runs or an LLM call runs, and stands otherwise;
 * with no work the dot is the records': red while one failed, grey otherwise, none when the list is empty. The blink is the caller's to
 * delay (`STAND_GRACE_MS`): this says what is true now.
 */
export function queueDot(input: QueueDotInput): BarDot {
  const { queue, finished } = input;
  if (queue !== undefined && queueHasWork(queue)) {
    const moves = queue.running !== null || queue.llm.some((task) => task.state === 'running');
    return moves ? 'moving' : 'standing';
  }
  if (finished.count === 0) {
    return null;
  }
  return finished.failed > 0 ? 'failed' : 'finished';
}

/**
 * The downloads' dot (the same mechanic): lit while the bytes move, blinking while they stand still; with nothing to download it is the
 * failure's red while a failed file waits for another try, none otherwise.
 */
export function downloadsDot(active: boolean, stalled: boolean, failed = false): BarDot {
  if (!active) {
    return failed ? 'failed' : null;
  }
  return stalled ? 'standing' : 'moving';
}
