import { JOB_STATES, TERMINAL_JOB_STATES } from '@onart/contracts';

import type { JobState } from '@onart/contracts';

/**
 * The moves a job may make: `queued → waiting_gpu → starting → running →
 * done | failed | cancelled`; a job may also be cancelled or fail from any state before it
 * finishes, and `waiting_gpu` is skipped when the gate lets it go at once. A job whose
 * engine failed with an OOM or CUDA error goes back from `starting` or `running` to `queued`
 * for its one retry. `cached` exists only from insertion. A job whose model
 * parts are not in memory waits in `waiting_model` (from `queued`, `waiting_gpu`, `starting` or `running`) until they are
 * held (back to `queued`) or it is cancelled. A running job goes there when ComfyUI meets a part no longer held
 * (`OnartNotLoaded`, failure kind `not-loaded`), or when its engine is gone (CUDA error, crash): never `failed` for that.
 */
const NEXT: Readonly<Record<JobState, readonly JobState[]>> = {
  queued: ['waiting_gpu', 'waiting_model', 'starting', 'failed', 'cancelled'],
  waiting_gpu: ['starting', 'waiting_model', 'failed', 'cancelled'],
  waiting_model: ['queued', 'failed', 'cancelled'],
  starting: ['running', 'queued', 'waiting_model', 'failed', 'cancelled'],
  running: ['done', 'queued', 'waiting_model', 'failed', 'cancelled'],
  done: [],
  failed: [],
  cancelled: [],
  cached: [],
};

/** True when a job in `from` may move to `to`. */
export const canMoveJob = (from: JobState, to: JobState): boolean => NEXT[from].includes(to);

/**
 * The states of a job that has not finished: it is waiting or working (`queued`, `waiting_gpu`, `waiting_model`, `starting`,
 * `running`) and may still read its input files. What a restart cancels, and what the frames-in-use and needs checks scan.
 */
export const ACTIVE_JOB_STATES: readonly JobState[] = JOB_STATES.filter(
  (state) => !TERMINAL_JOB_STATES.includes(state),
);
