import { AppError } from '@onart/contracts';

import { seesNormalOnly, sideIn } from '../http/remote-guard.ts';

import type { AnonymousScope } from '../anonymous-scope.ts';
import type { ApiContract, QueueStatus } from '@onart/contracts';
import type { CancelJobs, ClearQueue, GetJob, ListJobs, SkipJob } from '@onart/core';
import type { implement } from '@orpc/server';

/** The implementer `createRouter` builds the router from. */
type Implementer = ReturnType<typeof implement<ApiContract>>;

/** What the `jobs` and `queue` handlers call. */
export interface QueueRoutes {
  getJob: GetJob;
  cancelJobs: CancelJobs;
  /** `jobs.skip`: ends a running frame early; the engine's refusals are typed `CONFLICT`s. */
  skipJob: SkipJob;
  listJobs: ListJobs;
  getQueueStatus: () => QueueStatus;
  /** `queue.clear`: cancels every job that has not started and answers what the undo resubmits. */
  clearQueue: ClearQueue;
  pauseQueue: () => QueueStatus;
  resumeQueue: () => QueueStatus;
  /** What a side may not reach: the other side's jobs, and the queue as one side reads it. */
  scope: Pick<AnonymousScope, 'sideOf' | 'viewFor'>;
}

/** `NOT_FOUND` for an id of the other side, as for one that does not exist. */
export const refuseOtherSide = (
  scope: Pick<AnonymousScope, 'sideOf'>,
  context: unknown,
  id: string,
): void => {
  const side = scope.sideOf(id);
  if (side !== undefined && side !== sideIn(context)) {
    throw new AppError('NOT_FOUND', `Nothing with id ${id}`, { details: { id } });
  }
};

/**
 * The handlers of the `jobs` and `queue` groups, all by the caller's side: `jobs.list` answers its own side's jobs,
 * `jobs.get`, `jobs.cancel` and `jobs.skip` of the other side's id answer `NOT_FOUND`, `queue.clear` leaves the other side's jobs waiting, and
 * the queue status is the side's own with the other as one opaque row. An agent is always the normal side. Pause and
 * resume stay global: there is one GPU lane.
 */
export const queueRouter = (os: Implementer, deps: QueueRoutes) => {
  const viewFor = (context: unknown, status: QueueStatus): QueueStatus =>
    deps.scope.viewFor(sideIn(context), seesNormalOnly(context)).queue(status);
  const ownId = (context: unknown, id: string): void => {
    refuseOtherSide(deps.scope, context, id);
  };
  return {
    jobs: {
      list: os.jobs.list.handler(({ input, context }) =>
        deps.listJobs({
          ...input,
          normalOnly: sideIn(context) === 'normal',
          anonymousOnly: sideIn(context) === 'session',
        }),
      ),
      get: os.jobs.get.handler(({ input, context }) => {
        ownId(context, input.id);
        return deps.getJob(input);
      }),
      cancel: os.jobs.cancel.handler(({ input, context }) => {
        ownId(context, 'id' in input ? input.id : input.turnId);
        return deps.cancelJobs(input);
      }),
      skip: os.jobs.skip.handler(({ input, context }) => {
        ownId(context, input.id);
        return deps.skipJob(input);
      }),
    },
    queue: {
      status: os.queue.status.handler(({ context }) => viewFor(context, deps.getQueueStatus())),
      pause: os.queue.pause.handler(({ context }) => viewFor(context, deps.pauseQueue())),
      resume: os.queue.resume.handler(({ context }) => viewFor(context, deps.resumeQueue())),
      clear: os.queue.clear.handler(({ context }) =>
        deps.clearQueue((id) => deps.scope.sideOf(id) !== sideIn(context)),
      ),
    },
  };
};
