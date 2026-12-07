import { SKIP_REFUSAL } from '@onart/contracts';
import { skipRefusal } from '@onart/core';

import type { SkipResult } from '@onart/contracts';

/** Where the sampler stage of the running job stands, for `skip`: the steps finished, and the step a skip stops at. */
export interface Sampling {
  done: number;
  readonly steps: number;
  stopAt: number | undefined;
}

/** The generation job that runs on the stub, and its sampler stage while that stage is on. */
export interface CurrentJob {
  readonly jobId: string;
  sampling?: Sampling;
}

/**
 * The stub's `Engine.skip`: the rules of the real engine over the running job's sampler stage. A skip stops the stage at the end of
 * the step in flight; a second one for the same stage answers the same steps.
 * @throws {AppError} `CONFLICT` with a `SKIP_REFUSAL` reason.
 */
export const skipRunning = (current: CurrentJob | undefined, jobId: string): SkipResult => {
  if (current?.jobId !== jobId) {
    throw skipRefusal(SKIP_REFUSAL.notRunning);
  }
  const { sampling } = current;
  if (sampling === undefined) {
    throw skipRefusal(SKIP_REFUSAL.notSampling);
  }
  if (sampling.stopAt === undefined) {
    if (sampling.done >= sampling.steps - 1) {
      throw skipRefusal(SKIP_REFUSAL.lastStep);
    }
    if (sampling.done < 1) {
      throw skipRefusal(SKIP_REFUSAL.tooEarly);
    }
    sampling.stopAt = sampling.done + 1;
  }
  return { stepsDone: sampling.stopAt, stepsTotal: sampling.steps };
};
