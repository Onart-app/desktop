import { TERMINAL_JOB_STATES } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';

import type { EventBus } from '../../events/index.ts';
import type { Timers } from '../../system/index.ts';
import type { Scheduler } from './scheduler.ts';
import type { JobRepository } from './ports.ts';
import type { ProjectId } from '@onart/contracts';

/** What `makeStopProjectJobs` needs. */
export interface StopProjectJobsDeps {
  jobs: Pick<JobRepository, 'list'>;
  /** `cancel` stops the jobs; `status` and `cancelLease` the project's helper calls on the lane (prompt help and description). */
  scheduler: Pick<Scheduler, 'cancel' | 'cancelLease' | 'status'>;
  /** Heard for `job.updated` and `queue.status`: each one makes the project's live jobs and helper calls be counted again. */
  bus: Pick<EventBus, 'subscribe'>;
  timers: Timers;
  /** How long the jobs may take to stop, read at each call (0 while the studio stops: the queue is stopped by then). */
  waitMs: () => number;
}

/**
 * Cancels the project's queued and running jobs and helper calls and resolves once none of them waits or runs; a project with
 * none resolves at once.
 * @throws {AppError} `CONFLICT` (`details.reason: 'busy'`) when one is still live after `waitMs`.
 */
export type StopProjectJobs = (projectId: ProjectId) => Promise<void>;

/**
 * Builds the stop of one project's jobs (the anonymous session's end): every live job is cancelled through the
 * scheduler (a waiting one is removed, a running one interrupted by its engine), and so is every helper call made for the
 * project (its label is the prompt's first line: it must not outlive the project), then they are counted again at each
 * `job.updated` and `queue.status` until none is left or the wait runs out.
 */
export const makeStopProjectJobs = (deps: StopProjectJobsDeps): StopProjectJobs => {
  const liveJobs = (projectId: ProjectId) =>
    deps.jobs.list({ projectId }).filter((job) => !TERMINAL_JOB_STATES.includes(job.state));
  const liveCalls = (projectId: ProjectId) =>
    deps.scheduler.status().llm.filter((task) => task.projectId === projectId);
  const live = (projectId: ProjectId): number =>
    liveJobs(projectId).length + liveCalls(projectId).length;
  return (projectId) => {
    for (const job of liveJobs(projectId)) {
      deps.scheduler.cancel(job.id);
    }
    for (const task of liveCalls(projectId)) {
      deps.scheduler.cancelLease(task.id);
    }
    if (live(projectId) === 0) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const watch: { off?: () => void; cancelTimer?: () => void } = {};
      const stop = (): void => {
        watch.off?.();
        watch.cancelTimer?.();
      };
      watch.off = deps.bus.subscribe((event) => {
        if (
          (event.type === 'job.updated' || event.type === 'queue.status') &&
          live(projectId) === 0
        ) {
          stop();
          resolve();
        }
      });
      watch.cancelTimer = deps.timers.after(deps.waitMs(), () => {
        stop();
        reject(conflictRefusal('busy', 'A job or helper call of the project did not stop in time'));
      });
    });
  };
};
