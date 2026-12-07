import { AppError, isLocalPostProcess } from '@onart/contracts';

import { assertActiveFrame, joinWindows } from '../../frames/index.ts';
import { finishJob, payloadOf } from '../../generation/index.ts';

import type { FinishJobDeps } from '../../generation/index.ts';
import type { FrameBytes, FrameFiles, FrameRepository } from '../../frames/index.ts';
import type { JobRecord, JobRepository } from '../../queue/index.ts';
import type { Clock } from '../../system/index.ts';
import type { PixelSteps } from './ports.ts';
import type { ErrorPayload, JobId, LocalPostProcessKind, ProjectId } from '@onart/contracts';

/** What `makeRunLocalPost` needs. */
export interface RunLocalPostDeps extends FinishJobDeps {
  jobs: Pick<JobRepository, 'findRecord'>;
  frames: Pick<FrameRepository, 'findById'>;
  /** Reads the source's picture (a session picture is opened from its sealed container). */
  frameBytes: FrameBytes;
  steps: PixelSteps;
  /** Writes and removes the scratch file a normal project's result passes through. */
  files: Pick<FrameFiles, 'writeBytes' | 'remove'>;
  /** The folder of those scratch files (`data\cache\…`); the run removes its own file when it ends. */
  scratchDir: string;
  clock: Clock;
  /** Whether a job of this project leaves no trace on disk (the anonymous session's): its result is filed from memory, sealed. */
  leavesNoTrace: (projectId: ProjectId) => boolean;
  /** Hears an error that is not an `AppError`: a bug, logged by the composition root. */
  onUnexpected: (id: JobId, error: unknown) => void;
}

/** The local procedures' run: what the scheduler is to an engine's job, for a pixel step. */
export interface LocalPostRun {
  /** Runs a job that is already stored `queued`, after those before it; it never rejects (the job row tells). */
  start: (id: JobId) => Promise<void>;
  /** Takes a waiting job off, or has the running one file nothing; false when neither is this job, or its frame is already being filed. */
  cancel: (id: JobId) => boolean;
  /** Cancels every job that has not started and answers them, oldest first (`queue.clear`). */
  cancelPending: (keep?: (id: JobId) => boolean) => JobId[];
  /** Cancels what waits and what comes later, has the running one file nothing, and resolves once it ended. */
  stop: () => Promise<void>;
}

/**
 * The run in progress; `cancelled` is read between the step and the filing (a sharp call cannot be interrupted). Once
 * `filing`, the frame is on its way, so the job ends `done` and a cancel no longer claims it.
 */
interface CurrentRun {
  readonly id: JobId;
  cancelled: boolean;
  filing: boolean;
}

/** The step each local procedure applies to the source's bytes. */
const STEPS: Record<
  LocalPostProcessKind,
  (steps: PixelSteps, source: Uint8Array) => Promise<Uint8Array>
> = {
  whiten: (steps, source) => steps.whiten(source),
};

/** Reads the source, applies the step, and files the result as a frame: the end `run-job.ts` gives every job (`finishJob`). */
const produce = async (
  deps: RunLocalPostDeps,
  record: JobRecord,
  kind: LocalPostProcessKind,
  current: CurrentRun,
): Promise<void> => {
  const id = record.job.id;
  deps.tracker.move(id, 'starting');
  deps.tracker.move(id, 'running');
  const startedAt = deps.clock.now().getTime();
  const frameId = record.job.sourceFrameId;
  const source = frameId === undefined ? undefined : deps.frames.findById(frameId);
  if (source === undefined) {
    throw new AppError('NOT_FOUND', `No frame ${String(frameId)}`, {
      details: { frameId },
    });
  }
  assertActiveFrame(source);
  const picture = await STEPS[kind](deps.steps, await deps.frameBytes.read(source));
  if (current.cancelled) {
    throw new AppError('CANCELLED', `The job ${id} was cancelled`);
  }
  current.filing = true;
  const runMs = Math.max(0, deps.clock.now().getTime() - startedAt);
  const run = { short: record.resolved.model, engineVersion: deps.steps.version, startedAt, runMs };
  if (deps.leavesNoTrace(record.job.projectId)) {
    await finishJob(deps, record, { ...run, picture: { bytes: picture } });
    return;
  }
  // A normal project's frame is filed from a file, as an engine's output is: the scratch file is moved in, or removed.
  const outputPath = joinWindows(deps.scratchDir, `${id}.png`);
  try {
    await deps.files.writeBytes(outputPath, picture);
    await finishJob(deps, record, { ...run, picture: { outputPath } });
  } finally {
    await deps.files.remove(outputPath);
  }
};

/**
 * How a run's row ends when it is not `done`: `end` moves it, `ended` reads the error for the state. Neither ever throws: a
 * row that already ended some other way tells only the log, and a log that fails too (it asks a database that is closing
 * whose the job is) stops nothing behind it.
 */
const endingOf = (deps: Pick<RunLocalPostDeps, 'tracker' | 'onUnexpected'>) => {
  const tell = (id: JobId, error: unknown): void => {
    try {
      deps.onUnexpected(id, error);
    } catch {
      // nothing is left to tell it to
    }
  };
  const end = (id: JobId, state: 'cancelled' | 'failed', error?: ErrorPayload): void => {
    try {
      deps.tracker.move(id, state, error === undefined ? {} : { error });
    } catch (moveError) {
      tell(id, moveError);
    }
  };
  const ended = (id: JobId, error: unknown): void => {
    if (error instanceof AppError && error.code === 'CANCELLED') {
      end(id, 'cancelled');
      return;
    }
    if (!(error instanceof AppError)) {
      tell(id, error);
    }
    end(id, 'failed', payloadOf(error));
  };
  return { end, ended };
};

/**
 * Builds the run of a local procedure: a pixel step on the CPU with no engine and no GPU lane, so it
 * loads nothing. The job still lives in the queue and the journal as any procedure does: its row moves
 * `starting → running → done` through the tracker (`job.updated`), and its frame is filed by `finishJob`, the same end
 * as `makeRunJob`. A failure ends the row `failed` with the error as the API shows it. Runs go one at a time (a batch of
 * frames does not decode twenty pictures at once). A cancel ends the row `cancelled`: a waiting job never runs, a running
 * one finishes its step and files nothing.
 */
export const makeRunLocalPost = (deps: RunLocalPostDeps): LocalPostRun => {
  let tail: Promise<void> = Promise.resolve();
  let stopped = false;
  let current: CurrentRun | undefined;
  const waiting = new Set<JobId>();
  const { end, ended } = endingOf(deps);
  const run = async (id: JobId): Promise<void> => {
    if (!waiting.delete(id)) {
      return; // cancelled before its turn
    }
    current = { id, cancelled: false, filing: false };
    try {
      const record = deps.jobs.findRecord(id);
      const work = record?.postprocess;
      if (work === undefined || record?.job.state !== 'queued' || !isLocalPostProcess(work.kind)) {
        return; // swept before its turn, or not a local procedure
      }
      await produce(deps, record, work.kind, current);
    } catch (error) {
      ended(id, error);
    } finally {
      current = undefined;
    }
  };
  const cancelPending = (keep: (id: JobId) => boolean = () => false): JobId[] => {
    const ids = [...waiting].filter((id) => !keep(id));
    for (const id of ids) {
      waiting.delete(id);
      end(id, 'cancelled');
    }
    return ids;
  };
  return {
    start: (id) => {
      if (stopped) {
        end(id, 'cancelled');
        return Promise.resolve();
      }
      waiting.add(id);
      tail = tail.then(() => run(id));
      return tail;
    },
    cancel: (id) => {
      if (waiting.delete(id)) {
        end(id, 'cancelled');
        return true;
      }
      if (current?.id === id && !current.filing) {
        current.cancelled = true;
        return true;
      }
      return false;
    },
    cancelPending,
    stop: () => {
      stopped = true;
      cancelPending();
      if (current !== undefined) {
        current.cancelled = true;
      }
      return tail;
    },
  };
};
