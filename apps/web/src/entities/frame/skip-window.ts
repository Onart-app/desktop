import type { Job } from '@onart/contracts';

/**
 * Whether a running job offers «Пропустити решту кроків» now: its graph can stop the sampler (`progress.skippable`) and the step in
 * flight is neither the first (nothing is done yet) nor one of the last two (finishing is no later than stopping). The one place
 * the tile, the queue row and the pending tile's menu read, so they all show the act in the same window.
 */
export function skipOffered(job: Pick<Job, 'state' | 'progress'>): boolean {
  const { step, steps, skippable } = job.progress ?? {};
  return (
    job.state === 'running' &&
    skippable === true &&
    step !== undefined &&
    steps !== undefined &&
    step >= 1 &&
    step <= steps - 2
  );
}
