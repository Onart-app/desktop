import {
  AppError,
  cardIdOf,
  DEFAULT_PROFILE_NAME,
  heldKindOf,
  isLocalPostProcess,
  partLoadType,
} from '@onart/contracts';

import { assertEngineInUse } from '../../engines/index.ts';
import { assertActiveFrame, takeCachedMain } from '../../frames/index.ts';
import {
  isRemoteAdapter,
  notLoadedHint,
  priorityFor,
  procedureAdapter,
  refuseMissingModelFiles,
} from '../../generation/index.ts';
import { planPostProcess } from '../domain/procedures.ts';
import { checkRequest, keyOf, pressOf, workOf } from './press.ts';
import { refuseNothingToWhiten } from './refuse-whiten.ts';

import type { ChooseHelper } from './ports.ts';
import type { WhitenCheckDeps } from './refuse-whiten.ts';
import type { EngineEntry, EngineRegistry } from '../../engines/index.ts';
import type { EventBus } from '../../events/index.ts';
import type { CachedMainDeps, FrameRepository } from '../../frames/index.ts';
import type { AdapterRegistry, JobParts, MissingFiles } from '../../generation/index.ts';
import type { MemoryConfig } from '../../memory/index.ts';
import type { JobRepository } from '../../queue/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { ThreadRepository, TurnRepository } from '../../threads/index.ts';
import type {
  DegridMode,
  Frame,
  Job,
  JobId,
  MemoryPartKey,
  ModelAdapter,
  ModelId,
  PostProcessKind,
  PostProcessRequest,
  PostProcessWork,
  ResolvedJob,
  Room,
  SubmitResult,
  Thread,
  Turn,
} from '@onart/contracts';

/** What `makeSubmitPostProcess` needs. */
export interface SubmitPostProcessDeps extends CachedMainDeps {
  threads: Pick<ThreadRepository, 'findById'>;
  turns: TurnRepository;
  jobs: JobRepository;
  frames: Pick<FrameRepository, 'findById' | 'findActiveByKey' | 'update'>;
  adapters: AdapterRegistry;
  engines: EngineRegistry;
  ids: IdGen;
  clock: Clock;
  bus: EventBus;
  /** Hands a queued job to the scheduler. */
  enqueue: (id: JobId) => void;
  /** Starts a queued job of a local procedure beside the scheduler: no engine, no GPU lane (`makeRunLocalPost`). */
  runLocal: (id: JobId) => void;
  /** The parts the procedure's graph loads (generation's `makeJobParts`); with `held` a submit sees which are not in memory. */
  partsOf?: JobParts | undefined;
  /** The keys held in memory now (`PartMemory.held`). */
  held?: (() => ReadonlySet<MemoryPartKey>) | undefined;
  /** The keys a load is queued or running for (`PartMemory.loading`): a procedure whose part is on its way is accepted. */
  loading?: (() => ReadonlySet<MemoryPartKey>) | undefined;
  /** The room a waiting submit is offered (memory's `offerFor`); without it no `waitingFor`. */
  offerFor?:
    | ((keys: readonly MemoryPartKey[]) => {
        readonly offer: 'vram' | 'ram' | 'none';
        readonly room: Room;
      })
    | undefined;
  /** The «Автоматично» switches, live: a refusing submit ignores the parts of the types they load by themselves. */
  autoLoad?: MemoryConfig['autoLoad'] | undefined;
  /**
   * Looks for the procedure's model file on disk (`kind` as the model, no files); called only when the job must run, not for a
   * cached answer or a local procedure. Without it nothing is checked and the engine is the one to refuse a missing file.
   */
  missingFiles?: MissingFiles | undefined;
  /**
   * The helper model an upscale, a cut-out or a restore runs (the user's pick, or the row a call names). Without it a job names none and the
   * engine runs today's model of the kind.
   */
  chooseHelper?: ChooseHelper | undefined;
  /** The degrid choice of the settings, read at each press (`settings.helpers.degrid`); absent reads `auto`. */
  degrid?: (() => DegridMode) | undefined;
  /** Reads the ground of a frame filed before the fact was kept (`refuseNothingToWhiten`). Without it a frame with no fact is whitened as it always was. */
  groundOf?: WhitenCheckDeps['groundOf'];
}

/** Answers `postprocess.run`. */
export type SubmitPostProcess = (request: PostProcessRequest) => Promise<SubmitResult>;

/**
 * The engine build part of a local procedure's frame key and its job row's `adapterVersion`: a pixel step has no engine
 * lock, and its own changes bump the procedure's `version`.
 */
const LOCAL_ENGINE_LOCK = 'local';

/**
 * The adapter and engine a job row stands on. A local procedure runs on no engine: it has no `entry`,
 * and an `adapter` only when its model is registered (the row of an imported source names the registry's first one).
 */
interface Runner {
  readonly adapter: ModelAdapter | undefined;
  readonly entry: EngineEntry | undefined;
}

/** What a procedure makes of the source's `transparent` flag: a cutout is RGBA by construction, a whitened picture is flattened; the rest keep it. */
const TRANSPARENT_AFTER: Readonly<Partial<Record<PostProcessKind, boolean>>> = {
  cutout: true,
  whiten: false,
};

/**
 * The parameters the child frame records: a generated source's, at the output size, parent = source. An
 * imported source has no parameters to inherit: the job row gets neutral values (the registry's first model, the
 * `standard` profile, an empty prompt, seed 0, one step) that are never shown, because the child is saved with
 * `origin: 'imported'` and records none of them.
 */
const childParameters = (
  { frame: source, ...runner }: Source,
  request: PostProcessRequest,
  target: { width: number; height: number },
  jobId: JobId,
): ResolvedJob => {
  const transparent = TRANSPARENT_AFTER[request.kind] ?? source.transparent;
  if (source.origin === 'imported') {
    const { adapter } = runner;
    if (adapter === undefined) {
      throw new AppError('INTERNAL', 'No model to name the job of an imported picture after', {
        details: { frameId: source.id },
      });
    }
    return {
      jobId,
      model: adapter.manifest.id,
      adapterVersion: `${adapter.manifest.version}+${runner.entry?.lock ?? LOCAL_ENGINE_LOCK}`,
      mode: request.kind,
      profile: DEFAULT_PROFILE_NAME,
      prompt: '',
      promptResolved: '',
      negative: '',
      seed: 0,
      width: target.width,
      height: target.height,
      steps: 1,
      cfg: 1,
      transparent,
      refs: [],
      loras: [],
      parentId: source.id,
    };
  }
  return {
    jobId,
    model: source.model,
    adapterVersion: source.adapterVersion,
    mode: request.kind,
    profile: source.profile,
    prompt: source.prompt,
    promptResolved: source.promptResolved,
    ...(source.style === undefined ? {} : { style: source.style }),
    negative: source.negative,
    ...(source.topic === undefined ? {} : { topic: source.topic }),
    seed: source.seed,
    width: target.width,
    height: target.height,
    steps: source.steps,
    cfg: source.cfg,
    ...(source.sampler === undefined ? {} : { sampler: source.sampler }),
    ...(source.scheduler === undefined ? {} : { scheduler: source.scheduler }),
    ...(source.strength === undefined ? {} : { strength: source.strength }),
    transparent,
    refs: [],
    loras: source.loras,
    parentId: source.id,
  };
};

/** What the request points at, checked: the source frame, its thread and the model whose engine runs it. */
interface Source extends Runner {
  readonly frame: Frame;
  readonly thread: Thread;
}

/** The engine entry no remote model runs on, which stands in for the local engine when no local model is registered. */
const standInOfLocalEngine = (deps: SubmitPostProcessDeps): EngineEntry | undefined => {
  const remoteKinds = new Set(
    deps.adapters
      .list()
      .filter(isRemoteAdapter)
      .map((adapter) => adapter.manifest.engine),
  );
  return deps.engines.all().find((entry) => !remoteKinds.has(entry.engine.kind));
};

/** Finds the active source frame, its thread and the engine of its model. */
const loadSource = (deps: SubmitPostProcessDeps, request: PostProcessRequest): Source => {
  const frame = deps.frames.findById(request.frameId);
  if (frame === undefined) {
    throw new AppError('NOT_FOUND', `No frame ${request.frameId}`, {
      details: { frameId: request.frameId },
    });
  }
  assertActiveFrame(frame);
  const thread = deps.threads.findById(frame.threadId);
  if (thread === undefined) {
    throw new AppError('NOT_FOUND', `No thread ${frame.threadId}`, {
      details: { threadId: frame.threadId },
    });
  }
  // A generated frame runs on its own model's engine when the model is registered; an imported picture, or a frame whose model
  // left the registry, runs on the registry's first one (the composition root lists the real models before the stub).
  const adapter = procedureAdapter(
    deps.adapters,
    frame.origin === 'generated' ? frame.model : undefined,
  );
  if (isLocalPostProcess(request.kind)) {
    return { frame, thread, adapter, entry: undefined }; // a pixel step needs no engine
  }
  if (adapter === undefined) {
    // a studio with remote models only: the local engine's stand-in (not installed) names the refusal, as for a local model
    assertEngineInUse(standInOfLocalEngine(deps), { frameId: frame.id });
  }
  const entry = adapter && deps.engines.get(adapter.manifest.engine);
  if (adapter === undefined || entry === undefined) {
    throw new AppError('INTERNAL', 'No model with a set-up engine to run the procedure on', {
      details: frame.origin === 'generated' ? { model: frame.model } : { frameId: frame.id },
    });
  }
  assertEngineInUse(entry, { frameId: frame.id }); // an install or sync has it out of use, as for `generate.submit`
  return { frame, thread, adapter, entry };
};

/**
 * The model a procedure's job row names: the frame's own, except a remote model, which the procedure never runs on: the row
 * names the local model whose engine runs it, so the queue reads that engine for the job.
 */
const jobModelOf = (deps: SubmitPostProcessDeps, source: Source, model: ModelId): ModelId => {
  const own = deps.adapters.get(model);
  return own !== undefined && isRemoteAdapter(own) ? (source.adapter?.manifest.id ?? model) : model;
};

/** What a job row is made of. */
interface JobRowInput {
  readonly jobId: JobId;
  readonly turn: Turn;
  readonly frame: Frame;
  /** The model the job row names: the source's, or the first one for an imported source. */
  readonly model: ModelId;
  readonly kind: PostProcessKind;
  /** The active child that already answers this request, unless `force`. */
  readonly cached: Frame | undefined;
  /** The name of the helper model the job runs. */
  readonly helper: string | undefined;
  readonly now: string;
}

/** The job row: `cached` at once when a child frame answers it, else `queued`. */
const jobRow = ({ jobId, turn, frame, model, kind, cached, helper, now }: JobRowInput): Job => ({
  id: jobId,
  turnId: turn.id,
  projectId: frame.projectId,
  threadId: turn.threadId,
  author: turn.author,
  model,
  mode: kind,
  seed: frame.origin === 'generated' ? frame.seed : 0,
  state: cached === undefined ? 'queued' : 'cached',
  priority: priorityFor(turn.author),
  attempts: 0,
  ...(cached === undefined ? {} : { frameId: cached.id, finishedAt: now }),
  sourceFrameId: frame.id,
  ...(helper === undefined ? {} : { helper }),
  reads: [frame.id],
  cardId: cardIdOf(frame),
  createdAt: now,
});

/**
 * Refuses a procedure whose parts are not in memory when the caller asked for that (`ifNotLoaded` `refuse`): nothing is
 * stored. A cached answer needs no part; the source's own diffusion model is not one of them.
 * @throws {AppError} `MODEL_NOT_LOADED` with `details { postprocess, missing: [{ key, role, name }], hint }`.
 */
const refuseNotLoaded = (
  deps: SubmitPostProcessDeps,
  request: PostProcessRequest,
  resolved: ResolvedJob,
  work: PostProcessWork,
): void => {
  const { partsOf, held, loading } = deps;
  if ((request.ifNotLoaded ?? 'wait') !== 'refuse' || partsOf === undefined || held === undefined) {
    return;
  }
  const inMemory = new Set<MemoryPartKey>([...held(), ...(loading?.() ?? [])]);
  const switches = deps.autoLoad?.();
  const missing = partsOf(resolved, work).filter(
    // a procedure's parts carry the aux type (`makeJobParts`), whatever their loader's role (SeedVR2's model is a diffusion loader)
    (part) => !inMemory.has(part.key) && switches?.[partLoadType(part)] !== true, // «Автоматично» types are loaded by the queue (F5)
  );
  if (missing.length === 0) {
    return;
  }
  throw new AppError(
    'MODEL_NOT_LOADED',
    `The ${request.kind} part is not in memory: load it first`,
    {
      details: {
        postprocess: request.kind,
        missing: missing.map((part) => ({
          key: part.key,
          role: part.role,
          name: part.file ?? part.class,
        })),
        hint: notLoadedHint(`onart load --pp ${request.kind}`, missing, switches),
      },
    },
  );
};

/**
 * What a procedure that waits says it waits for: its missing part keys and the room offer. Undefined
 * when its policy is `refuse`, nothing is missing, or the submit cannot see memory.
 */
const waitingForOf = (
  deps: SubmitPostProcessDeps,
  request: PostProcessRequest,
  resolved: ResolvedJob,
  work: PostProcessWork,
): SubmitResult['waitingFor'] => {
  const { partsOf, held, offerFor } = deps;
  if ((request.ifNotLoaded ?? 'wait') !== 'wait' || partsOf === undefined || held === undefined) {
    return undefined;
  }
  if (offerFor === undefined) {
    return undefined;
  }
  const inMemory = held();
  const keys = partsOf(resolved, work)
    .filter((part) => !inMemory.has(part.key))
    .map((part) => part.key);
  if (keys.length === 0) {
    return undefined;
  }
  const { offer, room } = offerFor(keys);
  return { keys, offer, room };
};

/**
 * Refuses a procedure whose model file is not on disk (`refuseMissingModelFiles` with the kind as the model): nothing is
 * stored, so a queued job never reaches an engine that cannot load it. A local procedure has no engine and an engine that
 * does not use the GPU (the stub) loads no weights, so neither has a file to miss.
 * @throws {AppError} `CONFLICT` with `details.reason` `model-files`.
 */
const refuseMissingFile = (
  deps: SubmitPostProcessDeps,
  request: PostProcessRequest,
  entry: EngineEntry | undefined,
  chosen: boolean,
): Promise<void> =>
  // a model the studio chose (`chooseHelper`) was checked on disk when it was chosen; the guard looks at the kind's own file only when none was
  loadsWeights(entry) && !chosen
    ? refuseMissingModelFiles(deps.missingFiles, heldKindOf(request.kind), {})
    : Promise.resolve();

/**
 * What memory says of a procedure that is to run (not answered from the cache): a refusal when its parts are not in memory
 * and the caller asked for that, else what it waits for. A local procedure loads nothing, so it has neither.
 */
const judgeMemory = (
  deps: SubmitPostProcessDeps,
  request: PostProcessRequest,
  resolved: ResolvedJob,
  work: PostProcessWork,
): SubmitResult['waitingFor'] => {
  if (isLocalPostProcess(request.kind)) {
    return undefined;
  }
  refuseNotLoaded(deps, request, resolved, work);
  return waitingForOf(deps, request, resolved, work);
};

/** The request as a turn keeps it: without `ifNotLoaded`, so a resubmit never carries an old policy. */
const storedOf = (request: PostProcessRequest): PostProcessRequest => {
  const stored = { ...request };
  delete stored.ifNotLoaded;
  return stored;
};

/** Whether the engine a procedure runs on loads weights (an engine that does not, the stub, has no model file to miss); a local procedure has none. */
const loadsWeights = (entry: EngineEntry | undefined): boolean => entry?.usesGpu === true;

/** The `postprocess` turn of a press: its request as stored, its one job. */
const turnOf = (
  deps: SubmitPostProcessDeps,
  {
    request,
    frame,
    thread,
    jobId,
    now,
  }: { request: PostProcessRequest; frame: Frame; thread: Thread; jobId: JobId; now: string },
): Turn => ({
  kind: 'postprocess',
  id: deps.ids.next('turn'),
  projectId: frame.projectId,
  threadId: thread.id,
  author: request.author ?? 'user',
  createdAt: now,
  request: storedOf(request),
  jobIds: [jobId],
});

/** A job as the store reads it back, with the prompt line and the settled parameters it derives from the resolved request. */
const storedJob = (jobs: Pick<JobRepository, 'findById'>, job: Job): Job =>
  jobs.findById(job.id) ?? job;

/**
 * Builds the `postprocess.run` use case: one `postprocess` turn
 * with one job that runs a procedure (`upscale-2048`: degrid → the picked upscaler → Lanczos to
 * a 2048 long side, `upscale` the same to a size the request names; `cutout`: background removal into an RGBA PNG of the same
 * size; `restore`: the picked restorer, a cleaned picture of the same size) on a frame through the engine of the frame's model (an imported picture has none: the registry's first model's engine).
 * The helper model (`chooseHelper`) is fixed here and stored with the job; its key part is written only when it is not the kind's
 * default, so a press with today's defaults finds the child an earlier press made. The job goes through
 * the same scheduler as a generation (GPU lane, gate, retries, cancel); its result is a child
 * frame (parent link, own sidecar, the source's name plus `_2048` / `_cutout` / `_clean` / `_white`) in the source's thread. A local
 * procedure (`whiten`) is the exception: it needs no engine or model, so its job is handed to `runLocal`
 * instead of the scheduler, and it neither refuses nor waits for a part. An
 * active child with the same key (procedure, version, engine lock, source bytes) answers from
 * the cache — the job is `cached` — unless `force` is set. Nothing is stored on any failure.

 * The child is a new version of the source's card (`Job.cardId`, `ResolvedJob.cardId`), always; it becomes the card's
 * main by the rule of `storeFrame`. A cached child of the same card that the user asked for becomes the main (`takeCachedMain`).
 * @throws {AppError} `NOT_FOUND` (frame, its thread), `INVALID_INPUT` (a trashed frame, a frame
 * too large for the procedure), `INTERNAL` (the frame's model or its engine is not set up),
 * `MODEL_NOT_LOADED` when the procedure's part is not in memory and the request refuses that; `CONFLICT`
 * (`details.reason` `model-files`, `model` the procedure's kind) when its model file is not on disk and the job must run;
 * `ENGINE_UNAVAILABLE` when the engine is out of use; `INVALID_INPUT` also for extras that do not fit the procedure; `CONFLICT`
 * (`nothing-to-whiten`) for a whiten that would change nothing, and (`no-helper`, `kind`) for an upscale, a cut-out or a restore with no model
 * of its kind installed.
 */
export const makeSubmitPostProcess =
  (deps: SubmitPostProcessDeps): SubmitPostProcess =>
  (request) =>
    Promise.try(async () => {
      checkRequest(request);
      const source = loadSource(deps, request);
      const { frame, thread, entry } = source;
      await refuseNothingToWhiten(deps, request, frame);
      const plan = planPostProcess(request.kind, frame, request.upscale);
      if (plan.kind === 'refused') {
        throw new AppError('INVALID_INPUT', plan.reason, { details: { frameId: frame.id } });
      }
      const press = await pressOf(
        { ...deps, loadsWeights: loadsWeights(entry) },
        frame,
        request,
        plan.target,
      );
      const key = keyOf(frame, request, {
        ...press,
        engineLock: entry?.lock ?? LOCAL_ENGINE_LOCK,
        target: plan.target,
      });
      const cached =
        request.force === true ? undefined : deps.frames.findActiveByKey(frame.projectId, key);
      const now = deps.clock.now().toISOString();
      const jobId = deps.ids.next('job');
      const turn = turnOf(deps, { request, frame, thread, jobId, now });
      const resolved: ResolvedJob = {
        ...childParameters(source, request, plan.target, jobId),
        cardId: cardIdOf(frame),
      };
      const work = workOf(frame, request.kind, press);
      if (cached === undefined) {
        await refuseMissingFile(deps, request, entry, press.choice !== undefined);
      }
      const waitingFor =
        cached === undefined ? judgeMemory(deps, request, resolved, work) : undefined;
      const job = jobRow({
        jobId,
        turn,
        frame,
        model: jobModelOf(deps, source, resolved.model),
        kind: request.kind,
        cached,
        helper: press.choice?.helper.name,
        now,
      });
      await takeCachedMain(deps.setMain, cached, { cardId: resolved.cardId, author: turn.author });
      deps.turns.insert(turn);
      deps.bus.publish({ type: 'turn.created', data: turn });
      deps.jobs.insert({
        job,
        resolved,
        key,
        warnings: [],
        postprocess: work,
      });
      deps.bus.publish({ type: 'job.updated', data: storedJob(deps.jobs, job) });
      if (job.state === 'queued') {
        (isLocalPostProcess(request.kind) ? deps.runLocal : deps.enqueue)(job.id);
      }
      return {
        turnId: turn.id,
        jobIds: [jobId],
        cached: cached === undefined ? [] : [{ jobId, frameId: cached.id }],
        warnings: [],
        ...(waitingFor === undefined ? {} : { waitingFor }),
      };
    });
