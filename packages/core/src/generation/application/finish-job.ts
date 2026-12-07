import { AppError } from '@onart/contracts';

import { helperFilesOf } from '../../frames/index.ts';

import type { EventBus } from '../../events/index.ts';
import type { SaveFrame } from '../../frames/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type { JobRecord, JobTracker } from '../../queue/index.ts';
import type { ThreadRepository } from '../../threads/index.ts';
import type {
  ErrorPayload,
  FrameId,
  FrameProvider,
  PostProcessHelper,
  SkipResult,
} from '@onart/contracts';

/** What the end of a job needs: where its picture is filed and who is told. */
export interface FinishJobDeps {
  tracker: JobTracker;
  projects: Pick<ProjectRepository, 'findById'>;
  threads: Pick<ThreadRepository, 'findById'>;
  saveFrame: SaveFrame;
  bus: EventBus;
}

/** A job's error as the API shows it: an `ENGINE_FAILED` always says its `kind`. */
export const payloadOf = (error: unknown): ErrorPayload => {
  if (!(error instanceof AppError)) {
    return { code: 'INTERNAL', message: 'The job failed unexpectedly' };
  }
  const payload = error.toPayload();
  return error.code === 'ENGINE_FAILED' && error.details?.kind === undefined
    ? { ...payload, details: { ...error.details, kind: 'other' } }
    : payload;
};

/** What a finished run hands the filing: the picture and the names its frame records. */
export interface FinishedRun {
  /** The model's short name for the file name (unused for a post-processed child, which takes its source's name). */
  readonly short: string;
  /** The build that made the picture: the engine's, or the local step's. */
  readonly engineVersion: string;
  /** The extra start flags the engine ran with, when it had any (the sidecar's `engineFlags`). */
  readonly engineFlags?: readonly string[] | undefined;
  /** The steps the engine ran when the rest were skipped, and the steps its pass had (the sidecar's `stepsDone` and `stepsTotal`); absent when every step ran. */
  readonly skipped?: SkipResult | undefined;
  /** The seed a remote engine drew with, when it reports one: it is the frame's seed. */
  readonly seed?: number | undefined;
  /** The provider's server that made the picture and its id for the call; absent for a local run. */
  readonly provider?: FrameProvider | undefined;
  /** When the run began, in ms: the queue time of the frame is measured to it. */
  readonly startedAt: number;
  /** How long the run took, in ms. */
  readonly runMs: number;
  /** The picture: bytes in memory, or the PNG the engine wrote (`SaveFrame`'s two forms). */
  readonly picture: { readonly bytes: Uint8Array } | { readonly outputPath: string };
  /**
   * What the run files beside its frame before the job moves to `done` (a development studio's area pictures), so whoever waits for the
   * job finds it there; it never throws.
   */
  readonly beforeDone?: ((frameId: FrameId) => Promise<void>) | undefined;
}

/** The sidecar's helper of a post-processed child: its name and content hash, and the hash of each file beside the primary one. Nothing without a helper. */
const helperSidecarOf = (helper: PostProcessHelper | undefined) => {
  if (helper === undefined) {
    return {};
  }
  const files = helperFilesOf(helper);
  return {
    helper: { name: helper.name, sha256: helper.sha256, ...(files === undefined ? {} : { files }) },
  };
};

/**
 * The end every job shares: the finished picture becomes a frame of the job's project and thread
 * (a post-processed child takes its source's name), `frame.created` is published and the job moves to `done` with it.
 * @throws {AppError} `INTERNAL` when the job's project or thread is gone; whatever `saveFrame` throws.
 */
export const finishJob = async (
  deps: FinishJobDeps,
  record: JobRecord,
  run: FinishedRun,
): Promise<void> => {
  const { job, resolved } = record;
  const project = deps.projects.findById(job.projectId);
  const thread = deps.threads.findById(job.threadId);
  if (project === undefined || thread === undefined) {
    throw new AppError('INTERNAL', 'The project or thread of the job is gone', {
      details: { projectId: job.projectId, threadId: job.threadId },
    });
  }
  const frame = await deps.saveFrame({
    job: resolved,
    key: record.key,
    project,
    thread,
    turnId: job.turnId,
    author: job.author,
    short: run.short,
    ...(record.postprocess === undefined ? {} : { baseName: record.postprocess.baseName }),
    ...helperSidecarOf(record.postprocess?.helper),
    ...(record.postprocess?.plain === true ? { origin: 'imported' as const } : {}),
    engineVersion: run.engineVersion,
    ...(run.engineFlags === undefined ? {} : { engineFlags: run.engineFlags }),
    ...(run.skipped === undefined ? {} : { skipped: run.skipped }),
    ...(run.seed === undefined ? {} : { seed: run.seed }),
    ...(run.provider === undefined ? {} : { provider: run.provider }),
    warnings: record.warnings,
    timings: {
      queueMs: Math.max(0, run.startedAt - Date.parse(job.createdAt)),
      runMs: run.runMs,
    },
    ...run.picture,
  });
  deps.bus.publish({ type: 'frame.created', data: frame });
  await run.beforeDone?.(frame.id);
  deps.tracker.move(job.id, 'done', { frameId: frame.id });
};
