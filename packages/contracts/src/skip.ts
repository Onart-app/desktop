import { z } from 'zod';

/**
 * Why `jobs.skip` refused: the typed `details.reason` of a `CONFLICT`, the first that holds. The words a person reads come from
 * the reason, never from the message; `onart` and MCP carry the same `details`.
 *
 * - `skip-not-running`: the job is not running in the engine (queued, starting, done, unknown to it).
 * - `skip-not-sampling`: it runs, but no sampler pass is active (before the sampler, decoding), or its graph cannot stop one.
 * - `skip-too-early`: no step has finished yet.
 * - `skip-last-step`: the step in flight is the last one; finishing is no later than stopping.
 */
export const SKIP_REFUSAL = {
  notRunning: 'skip-not-running',
  notSampling: 'skip-not-sampling',
  tooEarly: 'skip-too-early',
  lastStep: 'skip-last-step',
} as const;

/** One `details.reason` of a refused `jobs.skip`. */
export type SkipRefusalReason = (typeof SKIP_REFUSAL)[keyof typeof SKIP_REFUSAL];

/**
 * Output of `jobs.skip`: the frame will be finished from `stepsDone` of `stepsTotal` steps (the engine stops at the end of the
 * step in flight and the graph goes on through the real VAE and the save). The job stays `running` and ends `done`.
 */
export const SkipResultSchema = z.object({
  stepsDone: z.int().positive(),
  stepsTotal: z.int().positive(),
});
/** Output of `jobs.skip`. */
export type SkipResult = z.infer<typeof SkipResultSchema>;
