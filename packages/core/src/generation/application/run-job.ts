import {
  AppError,
  connectionTypeOf,
  inputName,
  jobImages,
  TERMINAL_JOB_STATES,
} from '@onart/contracts';

import { modelShortName } from '../../frames/index.ts';
import { isPauseAbort, isStopAbort, providerInterrupted } from '../../queue/index.ts';
import { beginSpend } from '../../spend/index.ts';
import { untilAborted } from '../../system/index.ts';
import { adapterOfJob } from './adapter-registry.ts';
import { areaPictureFiles } from './area-pictures.ts';
import { forgetJob } from './forget-job.ts';
import { finishJob, payloadOf } from './finish-job.ts';
import { postJobOf } from './post-job.ts';
import { throttleProgress } from './progress-reporter.ts';

import type {
  EngineEntry,
  EnginePreview,
  EngineProgress,
  EngineRegistry,
  EngineResult,
} from '../../engines/index.ts';
import type { EventBus } from '../../events/index.ts';
import type { RefBytes, SaveFrame } from '../../frames/index.ts';
import type { ProjectRepository } from '../../projects/index.ts';
import type {
  JobOutcome,
  JobRecord,
  JobRepository,
  JobTracker,
  RunJob,
} from '../../queue/index.ts';
import type { RunSpend, SpendCall } from '../../spend/index.ts';
import type { Clock } from '../../system/index.ts';
import type { ThreadRepository } from '../../threads/index.ts';
import type { LivePreviews } from './live-previews.ts';
import type { AreaPictures } from './area-pictures.ts';
import type { AdapterRegistry } from './ports.ts';
import type {
  AreaPicture,
  EngineInput,
  EngineJob,
  FrameId,
  FrameProvider,
  JobId,
  JobProgress,
  ModelAdapter,
  ProjectId,
  ResolvedImage,
  ResolvedJob,
  RunPlacement,
} from '@onart/contracts';

/** What `makeRunJob` needs. */
export interface RunJobDeps {
  jobs: JobRepository;
  tracker: JobTracker;
  adapters: AdapterRegistry;
  engines: EngineRegistry;
  projects: Pick<ProjectRepository, 'findById'>;
  threads: Pick<ThreadRepository, 'findById'>;
  saveFrame: SaveFrame;
  bus: EventBus;
  clock: Clock;
  /**
   * Where the previews of a running job are kept; the run offers the engine's
   * previews to it, merges the revision into the job's progress, and drops the job's entry on every
   * ending. Without it the engine is asked for no previews.
   */
  previews?: LivePreviews | undefined;
  /**
   * Where the movable parts of a model run, read when the job is built: the live setting, so a change applies to
   * the next task. It is asked about the job itself: the text encoder goes to the processor only when the
   * setting says so and the job's own encoder variant (`job.files`) can run there. Handed to `adapter.buildJob`;
   * never part of the `ResolvedJob`, so the frame key is the same either way. Without it every job gets the
   * adapter's default placement.
   */
  placement?: ((job: ResolvedJob) => RunPlacement) | undefined;
  /**
   * Whether a job of this project leaves no trace in its engine (the anonymous session's): once its run ends —
   * done, failed or cancelled — the engine forgets it (`forgetJob`). Without it no job is forgotten.
   */
  leavesNoTrace?: ((projectId: ProjectId) => boolean) | undefined;
  /**
   * Reads the picture of an input image: a job `leavesNoTrace` names hands its engine the opened bytes of every input
   * (`EngineInput.bytes`), since a picture of the anonymous session is sealed on disk. Without it no input carries bytes.
   */
  inputBytes?: RefBytes | undefined;
  /**
   * The monthly limit, the price and the spend record: a remote job is judged against the limit just before it is sent and, once the
   * provider accepted its call, one entry is written for it (`charged` when its frame arrived, `maybe` for any other end). Absent: a
   * remote job is neither limited nor recorded.
   */
  spend?: RunSpend | undefined;
  /** Hears an error that is not an `AppError`: a bug, logged by the composition root. */
  onUnexpected: (id: JobId, error: unknown) => void;
  /** Hears a forget that failed: the job's outcome stands, the composition root logs it. */
  onForgetFailed?: ((id: JobId, error: unknown) => void) | undefined;
  /**
   * Where the pictures of the area passes are kept (a development studio only): a job that is not the anonymous session's asks its
   * adapter for them, and once its frame is saved the run hands them over. Without it no graph asks for any.
   */
  areaPictures?: AreaPictures | undefined;
  /** Hears a keep that failed: the job's frame stands, the composition root logs it. */
  onAreaPicturesFailed?: ((id: JobId, error: unknown) => void) | undefined;
}

/** Throws `CANCELLED` when the job's signal was aborted: a cancel that landed between two steps. */
const refuseIfAborted = (signal: AbortSignal): void => {
  if (signal.aborted) {
    throw new AppError('CANCELLED', 'the job was cancelled');
  }
};

/** `input` with the bytes of its picture, when `bytesOf` reads one (a job of the anonymous session). */
const withBytes = async (
  input: EngineInput,
  image: ResolvedImage | undefined,
  bytesOf: RefBytes | undefined,
): Promise<EngineInput> =>
  bytesOf === undefined || image === undefined
    ? input
    : { ...input, bytes: await bytesOf(image.ref) };

/** What the engine answered for a job and the pictures its graph was asked to show apart (none for a post-processing job). */
interface RanJob {
  readonly result: EngineResult;
  readonly pictures: readonly AreaPicture[];
}

/** Runs the job on its engine: a post-processing job through `postProcess`, any other through its adapter. */
const runOnEngine = async (
  record: JobRecord,
  entry: EngineEntry,
  adapter: ModelAdapter,
  run: {
    signal: AbortSignal;
    /** True for a job that leaves no trace in its engine (the anonymous session's): the engine keeps its pictures in memory. */
    session: boolean;
    /** Reads an input's picture; set for a job that leaves no trace in its engine. */
    bytesOf: RefBytes | undefined;
    /** Where the movable parts run (`RunJobDeps.placement`); read here, when the job is built. */
    placement: ((job: ResolvedJob) => RunPlacement) | undefined;
    /** Whether the graph is asked for the pictures of its area passes (`RunJobDeps.areaPictures`, never for a session job). */
    pictures: boolean;
    onProgress: (progress: EngineProgress) => void;
    onPreview: ((preview: EnginePreview) => void) | undefined;
    /** What is left of the monthly limit for a call whose provider quotes it (`SpendCall.left`). */
    spendLeft: number | undefined;
  },
): Promise<RanJob> => {
  const { signal, placement, onProgress, onPreview, bytesOf, session } = run;
  const marked = session ? ({ session: true } as const) : {};
  if (record.postprocess !== undefined) {
    const post = postJobOf(record.job.id, record.resolved, record.postprocess);
    const result = await entry.engine.postProcess(
      {
        ...post,
        ...marked,
        input: await withBytes(post.input, record.postprocess.source, bytesOf),
      },
      signal,
      onProgress,
    );
    return { result, pictures: [] };
  }
  const built: EngineJob = adapter.buildJob(
    record.resolved,
    placement?.(record.resolved),
    run.pictures ? { pictures: true } : undefined,
  );
  const images = new Map(jobImages(record.resolved).map((image) => [inputName(image), image]));
  const job: EngineJob = {
    ...built,
    ...marked,
    ...(run.spendLeft === undefined ? {} : { spendLeft: run.spendLeft }),
    inputs: await Promise.all(
      built.inputs.map((input) => withBytes(input, images.get(input.name), bytesOf)),
    ),
  };
  const result = await entry.engine.run(job, signal, onProgress, onPreview);
  return { result, pictures: built.pictures ?? [] };
};

/**
 * Where the finished picture is: the bytes the engine returned in memory (a session job), else the PNG it wrote in its
 * output folder.
 * @throws {AppError} `ENGINE_FAILED` when the engine produced neither.
 */
const pictureOf = (
  result: EngineResult,
): { readonly bytes: Uint8Array } | { readonly outputPath: string } => {
  if (result.picture !== undefined) {
    return { bytes: result.picture };
  }
  const output = result.outputs.find((file) => file.folder === 'output');
  if (output === undefined) {
    throw new AppError('ENGINE_FAILED', 'The engine finished without writing an image', {
      details: { kind: 'other' },
    });
  }
  return { outputPath: output.path };
};

/** The provider that drew a remote model's picture and the id it gave the call, for the frame's sidecar; none for a local run. */
const providerOf = (adapter: ModelAdapter, result: EngineResult): FrameProvider | undefined => {
  const { remote } = adapter.manifest;
  if (remote === undefined) {
    return undefined;
  }
  const requestId = result.used?.requestId;
  // a service keeps one connection, and its id is its type's; a protocol's connection says its type in its id
  return {
    id: remote.provider,
    type: connectionTypeOf(remote.provider),
    ...(requestId === undefined ? {} : { requestId }),
  };
};

/** Drops the job's live preview, if the studio keeps any. */
const forgetPreview = (deps: RunJobDeps, id: JobId): void => {
  deps.previews?.drop(id);
};

/**
 * The callbacks a run hands its engine: `onProgress` reports to the tracker through the throttle with
 * the revision of the latest kept preview merged in as `preview`; `onPreview` (none without a store) offers the
 * picture to the store and, when it is kept, reports the last progress again at once so the new revision reaches
 * the client with it (a progress that comes later carries it too).
 */
const liveReporting = (deps: RunJobDeps, id: JobId) => {
  const { previews } = deps;
  const report = throttleProgress(deps.clock, (progress) => deps.tracker.report(id, progress));
  let last: EngineProgress | undefined;
  let revision: number | undefined;
  let closed = false;
  const merged = (progress: EngineProgress): JobProgress =>
    revision === undefined ? progress : { ...progress, preview: revision };
  const onPreview = (preview: EnginePreview): void => {
    if (closed) {
      return; // the run has ended: a late picture must not recreate an entry nobody drops
    }
    const kept = previews?.offer(id, preview);
    if (kept !== undefined) {
      revision = kept;
      if (last !== undefined) {
        report(merged(last)); // a changed revision always passes the throttle
      }
    }
  };
  return {
    /** Called once the run has settled: later previews from the engine are ignored. */
    close: (): void => {
      closed = true;
    },
    onProgress: (progress: EngineProgress): void => {
      last = progress;
      report(merged(progress));
    },
    onPreview: previews === undefined ? undefined : onPreview,
  };
};

/**
 * Hands the store the pictures the run's area passes showed, once the frame is saved from the `output` file and before the job is
 * `done`, so whoever waits for the job finds them: a failure is told, never thrown, so the job's outcome never depends on them.
 */
const keepAreaPictures = async (
  deps: RunJobDeps,
  record: JobRecord,
  { result, pictures }: RanJob,
  frameId: FrameId,
): Promise<void> => {
  const { areaPictures: store } = deps;
  const { id } = record.job;
  if (store === undefined || pictures.length === 0) {
    return;
  }
  try {
    const files = areaPictureFiles(pictures, result.outputs, record.resolved.detail?.boxes);
    if (files.length > 0) {
      await store.keep(frameId, id, files);
    }
  } catch (error) {
    deps.onAreaPicturesFailed?.(id, error);
  }
};

/**
 * Runs the job on its engine and files its frame, keeping the spend record of a paid call: the entry is `charged` once the engine
 * returned the picture, whatever happens to its filing, and `maybe` when the run ended in any other way after the provider accepted it.
 */
const runAndFinish = async (
  deps: RunJobDeps,
  record: JobRecord,
  call: SpendCall | undefined,
  run: {
    adapter: ModelAdapter;
    entry: EngineEntry;
    signal: AbortSignal;
    session: boolean;
  },
): Promise<void> => {
  const { adapter, entry, signal, session } = run;
  const startedAt = deps.clock.now().getTime();
  const live = liveReporting(deps, record.job.id);
  let ran: RanJob;
  try {
    ran = await runOnEngine(record, entry, adapter, {
      signal,
      session,
      bytesOf: session ? deps.inputBytes : undefined,
      placement: deps.placement,
      pictures: deps.areaPictures !== undefined && !session,
      spendLeft: call?.left,
      onProgress: (progress) => {
        call?.noteProgress(progress);
        if (progress.notCharged !== true && progress.quote === undefined) {
          live.onProgress(progress); // a refused call's word and a quote are for the spend record alone
        }
      },
      onPreview: live.onPreview,
    }).finally(live.close);
  } catch (error) {
    call?.settle('maybe');
    throw error;
  }
  const { result } = ran;
  const requestId = result.used?.requestId;
  try {
    await finishJob(deps, record, {
      short: modelShortName(adapter.manifest),
      engineVersion: entry.version,
      ...(entry.flags === undefined ? {} : { engineFlags: entry.flags() }),
      skipped: result.skipped,
      seed: result.used?.seed,
      provider: providerOf(adapter, result),
      startedAt,
      runMs: result.durationMs,
      picture: pictureOf(result),
      beforeDone: (frameId) => keepAreaPictures(deps, record, ran, frameId),
    });
  } finally {
    call?.settle('charged', {
      requestId,
      frameId: deps.jobs.findById(record.job.id)?.frameId,
      cost: result.used?.cost,
    });
  }
};

/** Everything of one run, after the job reached `running`. */
const produce = async (
  deps: RunJobDeps,
  held: Map<JobId, number>,
  record: JobRecord,
  signal: AbortSignal,
): Promise<void> => {
  const { job } = record;
  refuseIfAborted(signal);
  const adapter = adapterOfJob(deps.adapters, record);
  const entry = adapter && deps.engines.get(adapter.manifest.engine);
  if (adapter === undefined || entry === undefined) {
    throw new AppError('INTERNAL', `The model ${job.model} or its engine is not set up`, {
      details: { model: job.model },
    });
  }
  // the last look at the limit before money can leave: a refusal here ends the job failed, never sent
  const call = await beginSpend(deps, held, record, adapter);
  try {
    deps.tracker.move(job.id, 'starting');
    // A cancel ends the job at once; the start goes on by itself for the next job to join (`untilAborted` keeps its failure from going unhandled)
    const started = entry.engine.ensureRunning();
    await untilAborted(started, signal).catch((error: unknown) => {
      refuseIfAborted(signal); // cancelled while the engine came up
      throw error;
    });
    refuseIfAborted(signal);
    deps.tracker.move(job.id, 'running');
    const session = deps.leavesNoTrace?.(job.projectId) === true;
    await runAndFinish(deps, record, call, { adapter, entry, signal, session });
  } finally {
    call?.settle('maybe'); // a job that ended before its call was accepted frees what it held; a call that was accepted has its entry already
  }
};

/** Makes the engine forget a job of the anonymous session once its run ended; a failure is told, never thrown. */
const forgetTraces = async (deps: RunJobDeps, record: JobRecord): Promise<void> => {
  try {
    await forgetJob({ ...deps, leavesNoTrace: deps.leavesNoTrace ?? (() => false) }, record);
  } catch (error) {
    deps.onForgetFailed?.(record.job.id, error);
  }
};

/**
 * Ends a run the engine stopped as `CANCELLED`. A pause (`PAUSED`) leaves the row at the step it reached for the scheduler
 * to put the job back in the queue; the studio's stop under a remote call that was sent ends it `failed` `interrupted`; any other abort
 * ends the job `cancelled`.
 */
const endCancelled = (deps: RunJobDeps, record: JobRecord, signal: AbortSignal): JobOutcome => {
  const { id } = record.job;
  if (isPauseAbort(signal)) {
    return { kind: 'paused' };
  }
  const provider = adapterOfJob(deps.adapters, record)?.manifest.remote?.provider;
  const row = deps.jobs.findById(id);
  if (provider !== undefined && isStopAbort(signal) && row?.state === 'running') {
    // the studio stopped under a call that was sent: it may have been charged, as after a crash, so the job is not simply cancelled
    deps.tracker.move(id, 'failed', {
      error: providerInterrupted(provider, row.progress?.requestId),
    });
    return { kind: 'finished' };
  }
  deps.tracker.move(id, 'cancelled');
  return { kind: 'finished' };
};

/**
 * Builds the use case that runs one job (the body of one turn on the GPU lane) — a generation through its adapter, a post-processing job (`record.postprocess`)
 * through the engine's `postProcess`, then the same filing as a frame: `starting` while the engine comes up (it starts here, on the first job that needs it,
 * never at server start), `running` with progress, then the engine's PNG becomes a frame and
 * the job `done`. An abort ends it `cancelled`. Any other failure is returned as a `failed`
 * outcome with the error's code and one human line (`ENGINE_FAILED` carries `details.kind`),
 * the row left at the step it reached: the scheduler decides between a retry and `failed`. The engine's live
 * previews go to `deps.previews` and their revision rides the job's progress; the job's entry is
 * dropped on every ending. A job `deps.leavesNoTrace` names (the anonymous session's) is forgotten by its engine on every
 * ending too (`forgetJob`), after its frame took the PNG. It also runs marked `session`: its inputs
 * carry their opened bytes (`deps.inputBytes`) and the engine returns the picture in memory (`EngineResult.picture`),
 * which the frame is saved from as bytes; no plain file of it touches the engine's folders.
 */
export const makeRunJob = (deps: RunJobDeps): RunJob => {
  // what the paid calls running now will cost, so frames that start together are judged together against the limit
  const held = new Map<JobId, number>();
  return async (id, signal): Promise<JobOutcome> => {
    const record = deps.jobs.findRecord(id);
    const at = record?.job.state;
    if (record === undefined || (at !== 'queued' && at !== 'waiting_gpu')) {
      return { kind: 'finished' }; // cancelled or swept before its turn
    }
    try {
      await produce(deps, held, record, signal);
      return { kind: 'finished' };
    } catch (error) {
      const state = deps.jobs.findById(id)?.state;
      if (state === undefined || TERMINAL_JOB_STATES.includes(state)) {
        throw error;
      }
      if (error instanceof AppError && error.code === 'CANCELLED') {
        return endCancelled(deps, record, signal);
      }
      if (!(error instanceof AppError)) {
        deps.onUnexpected(id, error);
      }
      return { kind: 'failed', error: payloadOf(error) };
    } finally {
      forgetPreview(deps, id); // done, failed, cancelled or about to be retried: the picture is gone
      await forgetTraces(deps, record);
    }
  };
};
