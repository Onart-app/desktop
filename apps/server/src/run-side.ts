import { SPEND_CURRENCY } from '@onart/contracts';
import { makeCancelInterruptedJobs, makeRefBytes, makeRunJob } from '@onart/core';
import { systemClock } from '@onart/infra';

import { buildSaveFrame } from './local-post.ts';

import type { JobId, ResolvedJob, RunPlacement } from '@onart/contracts';
import type {
  AdapterRegistry,
  EventBus,
  JobTracker,
  LivePreviews,
  RunJob,
  RunSpend,
} from '@onart/core';
import type { Logger } from 'pino';
import type { AnonymousScope } from './anonymous-scope.ts';
import type { EngineSetup } from './engines.ts';
import type { SessionLogs } from './session-logs.ts';
import type { Stores } from './stores.ts';

/** What the run of one job is built from. */
export interface RunSideContext {
  readonly stores: Stores;
  readonly bus: EventBus;
  readonly setup: EngineSetup;
  readonly adapters: AdapterRegistry;
  readonly log: Logger;
  readonly previews: LivePreviews;
  /** Where the movable parts of a model run, read for each job. */
  readonly placement: (job: ResolvedJob) => RunPlacement;
  /** The anonymous session's ids: its jobs leave no trace in the engine. */
  readonly scope: Pick<AnonymousScope, 'hidden'>;
  /** Where the lines about the session's jobs go. */
  readonly sessionLogs: SessionLogs;
  /** The monthly limit and the spend record of the paid calls. */
  readonly spend: RunSpend;
}

/**
 * The line of a job of the anonymous session its engine could not forget, after its run or at the purge: written
 * to the session's own log, which the purge removes.
 */
export const forgetFailedLog =
  (log: Logger, sessionLogs: SessionLogs) =>
  (jobId: JobId, error: unknown): void => {
    sessionLogs
      .of(log.child({ module: 'generation' }), jobId)
      .warn({ err: error, jobId }, 'the engine could not forget a job of the anonymous session');
  };

/**
 * The run of one job: its frame filed, its unexpected errors logged. The anonymous session's jobs leave
 * nothing in the engine, and their lines go to the session's own log.
 */
export const buildRunJob = (context: RunSideContext, tracker: JobTracker): RunJob => {
  const { stores, bus, setup, adapters, log, previews, placement, scope, sessionLogs, spend } =
    context;
  const { projects, threads, jobs, frames } = stores;
  const generationLog = log.child({ module: 'generation' });
  return makeRunJob({
    jobs,
    tracker,
    adapters,
    engines: setup.registry,
    projects,
    threads,
    saveFrame: buildSaveFrame(stores),
    bus,
    clock: systemClock,
    previews,
    placement,
    leavesNoTrace: (projectId) => scope.hidden(projectId),
    inputBytes: makeRefBytes({ frames, assets: stores.assets, frameBytes: stores.frameBytes }),
    spend,
    onUnexpected: (jobId, error) => {
      sessionLogs
        .of(generationLog, jobId)
        .error({ err: error, jobId }, 'a job failed unexpectedly');
    },
    onForgetFailed: forgetFailedLog(log, sessionLogs),
    areaPictures: stores.areaPictures,
    onAreaPicturesFailed: (jobId, error) => {
      generationLog.warn({ err: error, jobId }, 'the pictures of the area passes were not kept');
    },
  });
};

/**
 * The start-up sweep: what a previous run left unfinished is cancelled, except a remote job that had begun: it may have been charged,
 * so it fails `interrupted` and is never run again, and, once the provider had accepted it, the spend record holds it as a call that
 * `maybe` was charged. The log says how many it swept.
 */
export const sweepStale = (
  { stores, adapters, spend, log }: Pick<RunSideContext, 'stores' | 'adapters' | 'spend' | 'log'>,
  tracker: JobTracker,
): void => {
  const swept = makeCancelInterruptedJobs({
    jobs: stores.jobs,
    tracker,
    providerOf: (model) => adapters.get(model)?.manifest.remote?.provider,
    onInterrupted: (job, requestId) => {
      const remote = adapters.get(job.model)?.manifest.remote;
      if (remote !== undefined) {
        spend.record({
          at: systemClock.now().toISOString(),
          provider: remote.provider,
          model: job.model,
          endpoint: remote.endpoint,
          requestId,
          jobId: job.id,
          currency: SPEND_CURRENCY,
          amount: job.estimate ?? 0,
          state: 'maybe',
        });
      }
    },
  })();
  if (swept > 0) {
    log
      .child({ module: 'generation' })
      .warn({ swept }, 'cancelled jobs a previous run left unfinished');
  }
};
