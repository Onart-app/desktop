import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { isLocalPostProcess } from '@onart/contracts';
import { makeJobTracker, makeRunLocalPost, makeSaveFrame } from '@onart/core';
import { makeSharpPixelSteps, randomIds, systemClock } from '@onart/infra';

import type { AnonymousScope } from './anonymous-scope.ts';
import type { StudioConfig } from './config.ts';
import type { SessionLogs } from './session-logs.ts';
import type { Stores } from './stores.ts';
import type { JobId } from '@onart/contracts';
import type {
  EventBus,
  LocalPostRun,
  MoveGallery,
  Scheduler,
  SubmitPostProcess,
} from '@onart/core';
import type { Logger } from 'pino';

/** What the local procedures' run is built from. */
interface RunLocalContext {
  stores: Stores;
  bus: EventBus;
  config: StudioConfig;
  log: Logger;
  scope: Pick<AnonymousScope, 'hidden'>;
  sessionLogs: SessionLogs;
}

/** How a job's picture becomes a frame: one filing for the engines' jobs and the local procedures. */
export const buildSaveFrame = (stores: Stores) =>
  makeSaveFrame({
    frames: stores.frames,
    files: stores.files,
    ids: randomIds,
    clock: systemClock,
    session: stores.sessionPictures,
    lock: stores.frameLock,
  });

/**
 * The queue as the doors that stop jobs see it (`jobs.cancel`, `queue.clear`, a session's end, the studio's stop): the
 * scheduler's jobs and the local procedures', which never join its lane.
 */
const withLocalPost = (scheduler: Scheduler, local: LocalPostRun): Scheduler => ({
  ...scheduler,
  cancel: (id) => scheduler.cancel(id) || local.cancel(id),
  cancelPending: (keep) => [...scheduler.cancelPending(keep), ...local.cancelPending(keep)],
  stop: async () => {
    await Promise.all([scheduler.stop(), local.stop()]);
  },
});

/**
 * A local procedure writes its frame at once, with no queue a gallery move could hold: its submit is a writer of the
 * project files, so it goes through the move's guard (`CONFLICT moving`).
 */
export const guardLocalSubmit = <Submits extends { submitPostProcess: SubmitPostProcess }>(
  submits: Submits,
  galleryMove: Pick<MoveGallery, 'guard'>,
): Submits => ({
  ...submits,
  submitPostProcess: (request) =>
    isLocalPostProcess(request.kind)
      ? galleryMove.guard(() => submits.submitPostProcess(request))
      : submits.submitPostProcess(request),
});

/**
 * The run of the local procedures: pixel steps on the CPU beside the scheduler, with no engine. Its job rows and
 * its frame end as any job's do; a result for a normal project passes through a scratch file in `data\cache\pixel`,
 * which the run removes when it ends; what a crash left there goes here, at the start, when no job is in flight.
 */
const buildRunLocal = (context: RunLocalContext): LocalPostRun => {
  const { stores, bus, config, log, scope, sessionLogs } = context;
  const { projects, threads, jobs, frames, files } = stores;
  const generationLog = log.child({ module: 'generation' });
  const scratchDir = join(config.dataDir, 'cache', 'pixel');
  try {
    rmSync(scratchDir, { recursive: true, force: true, maxRetries: 3 }); // Defender may hold a file for a moment
  } catch (error) {
    // a held leftover must not stop the studio: a run writes under its own job's name, and the next start sweeps again
    generationLog.warn({ err: error }, 'cannot sweep the local procedures’ scratch files');
  }
  return makeRunLocalPost({
    jobs,
    tracker: makeJobTracker({ jobs, bus, clock: systemClock }),
    frames,
    projects,
    threads,
    saveFrame: buildSaveFrame(stores),
    bus,
    clock: systemClock,
    frameBytes: stores.frameBytes,
    steps: makeSharpPixelSteps(),
    files,
    scratchDir,
    leavesNoTrace: (projectId) => scope.hidden(projectId),
    onUnexpected: (jobId, error) => {
      sessionLogs
        .of(generationLog, jobId)
        .error({ err: error, jobId }, 'a local procedure failed unexpectedly');
    },
  });
};

/** The local procedures beside the queue: the start their submit calls, and the scheduler as the doors that stop jobs see it. */
export const buildLocalPost = (scheduler: Scheduler, context: RunLocalContext) => {
  const local = buildRunLocal(context);
  return {
    scheduler: withLocalPost(scheduler, local),
    runLocal: (id: JobId): void => void local.start(id),
  };
};
