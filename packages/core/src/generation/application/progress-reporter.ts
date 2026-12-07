import type { Clock } from '../../system/index.ts';
import type { JobProgress } from '@onart/contracts';

/** The shortest gap between two published progress events of the same node. */
const MIN_GAP_MS = 250;

/**
 * Wraps a progress sink so a 36-step sampler does not flood the event stream: a report goes
 * through when the phase or node changed, when the live preview's revision changed (a
 * new picture must reach the client at once), when a remote call got its request id (the job's record keeps it),
 * when the steps are done, or after `MIN_GAP_MS` since
 * the last one that went through.
 */
export const throttleProgress = (
  clock: Clock,
  sink: (progress: JobProgress) => void,
): ((progress: JobProgress) => void) => {
  let last: { progress: JobProgress; at: number } | undefined;
  return (progress) => {
    const now = clock.now().getTime();
    const changed =
      last?.progress.phase !== progress.phase ||
      last.progress.node !== progress.node ||
      last.progress.preview !== progress.preview ||
      last.progress.requestId !== progress.requestId;
    const finished = progress.steps !== undefined && progress.step === progress.steps;
    if (changed || finished || now - (last?.at ?? 0) >= MIN_GAP_MS) {
      last = { progress, at: now };
      sink(progress);
    }
  };
};
