import {
  AppError,
  imageRefsOf,
  imagesInOrder,
  modeInputs,
  partLoadType,
  resolveModelFiles,
  validateRequest,
} from '@onart/contracts';

import { resolveRequest } from '../domain/resolve-request.ts';
import { areaPassesOf } from './area-passes.ts';
import { followImages } from './follow-images.ts';
import { prepareJobs } from './prepare-jobs.ts';
import { notLoadedHint } from './not-loaded-hint.ts';
import { refuseCloud } from './refuse-cloud.ts';
import { refuseDerivedFrom } from './refuse-derived.ts';
import { refuseMissingModelFiles } from './refuse-missing-files.ts';
import { announceJobs, insertJobs, takeCachedMains } from './store-jobs.ts';
import { requestCardOf } from './version-base.ts';
import { assertEngineInUse } from '../../engines/index.ts';
import { requireProject } from '../../projects/index.ts';
import { judgeRequest, withEstimates } from '../../spend/index.ts';
import { areaTextsOf } from '../../prompts/index.ts';
import { conflictRefusal } from '../../system/index.ts';

import type { EngineEntry, EngineRegistry } from '../../engines/index.ts';
import type { EventBus } from '../../events/index.ts';
import type {
  CachedMainDeps,
  FollowRefs,
  FrameRepository,
  ResolveImages,
} from '../../frames/index.ts';
import type { LoraCatalog } from '../../loras/index.ts';
import type { FolderGone, ProjectRepository } from '../../projects/index.ts';
import type { EnginePart, MemoryConfig } from '../../memory/index.ts';
import type { JobRepository } from '../../queue/index.ts';
import type { JobOwnFiles, JobParts } from './parts-job.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { ThreadRepository, TurnRepository } from '../../threads/index.ts';
import type { ReadMaskChannel } from './detail-areas.ts';
import type { JobDraft } from './prepare-jobs.ts';
import type { SubmitCaller } from './refuse-cloud.ts';
import type { SpendPorts } from '../../spend/index.ts';
import type { VersionBase } from './version-base.ts';
import type { AdapterRegistry, MissingFiles, SeedSource } from './ports.ts';
import type { AreaPasses } from './area-passes.ts';
import type {
  AreaKind,
  GenerationRequest,
  CardId,
  JobId,
  Manifest,
  MemoryPartKey,
  ModelAdapter,
  ModelId,
  Project,
  ProjectId,
  ResolvedFiles,
  ResolvedLora,
  Room,
  SubmitResult,
  Thread,
  Turn,
} from '@onart/contracts';

/** What `makeSubmitGeneration` needs. */
export interface SubmitGenerationDeps extends CachedMainDeps {
  projects: Pick<ProjectRepository, 'findById'>;
  /**
   * Whether the project's folder is gone, asked of the disk now: a request into a project whose folder went is refused, so the
   * studio never makes a second folder beside the frames the first held. Absent: no folder is checked.
   */
  folderGone?: FolderGone | undefined;
  threads: Pick<ThreadRepository, 'findById'>;
  turns: TurnRepository;
  jobs: JobRepository;
  frames: Pick<FrameRepository, 'findActiveByKey' | 'findById'>;
  adapters: AdapterRegistry;
  engines: EngineRegistry;
  /** With `followRefs`, the resolver that also answers a picture about to follow (`makeResolveFollowing`). */
  resolveImages: ResolveImages;
  /**
   * Brings a frame or asset of another project that the request names into the request's project as an asset, once
   * every check has passed. Absent: the refs are taken as they are.
   */
  followRefs?: FollowRefs | undefined;
  /** Turns the request's LoRAs into hashed, checked ones (the catalog). */
  resolveLoras: LoraCatalog['resolve'];
  seeds: SeedSource;
  ids: IdGen;
  clock: Clock;
  bus: EventBus;
  /** Hands a queued job to the executor. */
  enqueue: (id: JobId) => void;
  /**
   * The variant the user chose per role for a model (`models.variants`, role → variant id), read on every submit
   * (the setting is live, and a job keeps the variant it was submitted with. A role with no entry, or a
   * stale one, uses the manifest's default. Without it every job loads the defaults.
   */
  chosenVariants?: ((model: ModelId) => Readonly<Record<string, string>>) | undefined;
  /**
   * Looks for the chosen model files on disk; called only when some seed is not answered by the cache.
   * Without it nothing is checked and the engine is the one to refuse a missing file.
   */
  missingFiles?: MissingFiles | undefined;
  /** The parts a job's graph loads (`parts-job.ts`); with `held` a submit can see which are not in memory. */
  partsOf?: JobParts | undefined;
  /**
   * The files the engine's own loaders of a job read inside the job (`makeJobOwnFiles`); a submit answers with the ones its new
   * jobs read (`SubmitResult.ownReads`), so a file that is not in memory is not a surprise.
   */
  ownFilesOf?: JobOwnFiles | undefined;
  /** The keys held in memory now (`PartMemory.held`). */
  held?: (() => ReadonlySet<MemoryPartKey>) | undefined;
  /**
   * The keys a load is queued or running for (`PartMemory.loading`): a submit whose parts are on their way is accepted
   * and runs after the Load, so `ifNotLoaded: 'refuse'` does not refuse them.
   */
  loading?: (() => ReadonlySet<MemoryPartKey>) | undefined;
  /**
   * The room a waiting submit is offered (memory's `offerFor`): `vram` fits, `ram` only, `none`. Without it
   * a waiting submit carries no `waitingFor`.
   */
  offerFor?:
    | ((keys: readonly MemoryPartKey[]) => {
        readonly offer: 'vram' | 'ram' | 'none';
        readonly room: Room;
      })
    | undefined;
  /**
   * The «Автоматично завантажувати» switches, read live: for `ifNotLoaded: 'refuse'` a part of a type that
   * loads by itself is not missing, because the queue loads it. Absent = every type is manual.
   */
  autoLoad?: MemoryConfig['autoLoad'] | undefined;
  /**
   * Whether a project is the anonymous session's: a remote model's request into it is refused (`cloud-not-for-session`), so
   * nothing of the session reaches a provider. Absent: no project is the session's.
   */
  isSessionProject?: ((projectId: ProjectId) => boolean) | undefined;
  /**
   * The user's switch that lets an agent start a paid call (`cloud.agentsMaySpend`), read at every submit. Absent: an agent never
   * may.
   */
  agentsMaySpend?: (() => boolean) | undefined;
  /**
   * The monthly limit, what this month has spent and the provider's price: a remote model's request that would pass the limit is
   * refused (`spend-limit`, or `price-unknown` while a limit is set and the price is not), and every frame that will run holds its
   * estimate. Absent: nothing is priced or limited.
   */
  spend?: SpendPorts | undefined;
  /**
   * Reads one colour channel of a mask picture, for a request with `detail`: the green areas become the boxes of its detail pass.
   * Absent: a request with `detail` is refused.
   */
  readMaskChannel?: ReadMaskChannel | undefined;
  /**
   * The default text of each area kind for a project's workspace («Промти»), read at every submit: what an area with no text of its
   * own is drawn from. Absent: the texts the studio ships.
   */
  areaTexts?: ((projectId: ProjectId) => Readonly<Record<AreaKind, string>>) | undefined;
}

/** Answers `generate.submit`. */
export type SubmitGeneration = (
  request: GenerationRequest,
  caller?: SubmitCaller,
) => Promise<SubmitResult>;

interface Context {
  readonly project: Project;
  readonly thread: Thread;
  readonly adapter: ModelAdapter;
  readonly entry: EngineEntry;
}

/** Finds what the request points at and checks it against the manifest. */
const loadContext = (
  deps: SubmitGenerationDeps,
  request: GenerationRequest,
  caller: SubmitCaller | undefined,
): Context => {
  const project = requireProject(deps.projects, request.projectId);
  const thread = deps.threads.findById(request.threadId);
  if (thread === undefined) {
    throw new AppError('NOT_FOUND', `No thread ${request.threadId}`, {
      details: { threadId: request.threadId },
    });
  }
  if (thread.projectId !== project.id) {
    throw new AppError('INVALID_INPUT', `Thread ${thread.id} belongs to another project`, {
      details: { threadId: thread.id, projectId: project.id },
    });
  }
  refuseDerivedFrom(deps.frames, request);
  const adapter = deps.adapters.get(request.model);
  if (adapter === undefined) {
    throw new AppError(
      'NOT_FOUND',
      `No model "${request.model}": the studio knows ${String(deps.adapters.list().length)}, and models.list names them`,
      { details: { model: request.model } },
    );
  }
  const entry = deps.engines.get(adapter.manifest.engine);
  if (entry === undefined) {
    throw new AppError('INTERNAL', `${adapter.manifest.label} needs an engine that is not set up`, {
      details: { model: request.model },
    });
  }
  assertEngineInUse(entry, { model: request.model });
  refuseCloud(deps, request, adapter, caller);
  const issues = validateRequest(request, adapter.manifest);
  const [first] = issues;
  if (first !== undefined) {
    // `reason` is the first issue's code (`RequestIssue['code']`), so a caller tells refusals apart without reading the list
    throw new AppError('UNSUPPORTED_BY_MODEL', issues.map((issue) => issue.message).join('; '), {
      details: { reason: first.code, mode: request.mode, issues },
    });
  }
  return { project, thread, adapter, entry };
};

/**
 * Whether a request edits an area with a text the studio may supply: a mask in a mode that takes one and has a prompt to write. Such a
 * request may carry no prompt, and its areas run their kinds' default texts.
 */
const editsArea = (manifest: Manifest, request: GenerationRequest): boolean => {
  const mode = manifest.modes[request.mode];
  return (
    mode !== undefined &&
    mode.prompt !== 'optional' &&
    modeInputs(mode).mask &&
    request.mask !== undefined
  );
};

/** Drafts of every seed, with the warnings of the resolution; with `cardId` every job makes a version of that card. */
const draftJobs = (
  deps: SubmitGenerationDeps,
  context: Context,
  request: GenerationRequest,
  settled: {
    loras: readonly ResolvedLora[];
    files: ResolvedFiles | undefined;
    cardId: CardId | undefined;
    batch: true | undefined;
    held: ReadonlySet<number>;
    areas: AreaPasses;
  },
): { drafts: JobDraft[]; warnings: readonly string[] } => {
  const { project, adapter, entry } = context;
  const { refs, init, mask, images } = imagesInOrder(
    request,
    deps.resolveImages(
      project.id,
      imageRefsOf(request).map(({ ref }) => ref),
    ),
  );
  const { areas } = settled;
  const resolution = resolveRequest({
    // the area edit's text may be its kind's default: the frame keeps the text it was drawn from
    request: areas.prompt === request.prompt ? request : { ...request, prompt: areas.prompt },
    manifest: adapter.manifest,
    adapterVersion: `${adapter.manifest.version}+${entry.lock}`,
    images: { refs, init, mask, named: images },
    loras: settled.loras,
    files: settled.files,
    detail: areas.detail,
    remove: areas.remove,
    feather: areas.feather,
  });
  return {
    drafts: prepareJobs(deps, request, resolution, settled),
    warnings: resolution.warnings,
  };
};

/**
 * Refuses a submit whose chosen model files are not on disk: ComfyUI would answer «Value not in list»
 * only once the job runs. Nothing is looked up when every seed is a cache hit (no engine run needs a file).
 * @throws {AppError} `CONFLICT` with `details { reason: 'model-files', model, files: [{ role, variant, name }] }`.
 */
const refuseMissingFiles = async (
  deps: SubmitGenerationDeps,
  model: ModelId,
  files: ResolvedFiles | undefined,
  drafts: readonly JobDraft[],
): Promise<void> => {
  if (drafts.every((draft) => draft.cached !== undefined)) {
    return;
  }
  await refuseMissingModelFiles(deps.missingFiles, model, files);
};

/**
 * The request as a turn keeps it: without `ifNotLoaded`, so a resubmit never carries an old policy, and without
 * `asVersion`, so «Згенерувати ще раз» and «Застосувати параметри» can never repeat it.
 */
const storedOf = (request: GenerationRequest): GenerationRequest => {
  const stored = { ...request };
  delete stored.ifNotLoaded;
  delete stored.asVersion;
  return stored;
};

/**
 * The parts of the drafts that are not in memory now, each once: a cached seed needs none. Undefined when the
 * submit cannot see memory (no `partsOf` / `held`). `counting` `loading` also counts a part whose load is on its way
 * as present (the refusal); without it only the held parts count (what the waiting submit waits for).
 */
const missingParts = (
  deps: SubmitGenerationDeps,
  drafts: readonly JobDraft[],
  counting: 'held' | 'held-or-loading',
): EnginePart[] | undefined => {
  const { partsOf, held, loading } = deps;
  if (partsOf === undefined || held === undefined) {
    return undefined;
  }
  const inMemory = new Set<MemoryPartKey>([
    ...held(),
    ...(counting === 'held-or-loading' ? (loading?.() ?? []) : []),
  ]);
  const missing = new Map<MemoryPartKey, EnginePart>();
  for (const draft of drafts.filter((one) => one.cached === undefined)) {
    for (const part of partsOf(draft.job).filter((one) => !inMemory.has(one.key))) {
      missing.set(part.key, part);
    }
  }
  return [...missing.values()];
};

/**
 * Refuses a submit whose parts are not in memory when the caller asked for that (`ifNotLoaded` `refuse`, the default for
 * an agent; the SPA's default is `wait`): nothing is stored. Cached seeds need no part.
 * @throws {AppError} `MODEL_NOT_LOADED` with `details { model, missing: [{ key, role, name }], hint }`.
 */
const refuseNotLoaded = (
  deps: SubmitGenerationDeps,
  request: GenerationRequest,
  drafts: readonly JobDraft[],
): void => {
  if ((request.ifNotLoaded ?? 'wait') !== 'refuse') {
    return;
  }
  const switches = deps.autoLoad?.();
  const missing = (missingParts(deps, drafts, 'held-or-loading') ?? []).filter(
    (part) => switches?.[partLoadType(part)] !== true, // a part of an «Автоматично» type is loaded by the queue (F5)
  );
  if (missing.length === 0) {
    return;
  }
  throw new AppError('MODEL_NOT_LOADED', `${request.model} is not in memory: load it first`, {
    details: {
      model: request.model,
      missing: missing.map((part) => ({
        key: part.key,
        role: part.role,
        name: part.file ?? part.class,
      })),
      hint: notLoadedHint(`onart load ${request.model}`, missing, switches),
    },
  });
};

/**
 * What a submit that waits says it waits for: the missing keys and the offer the room judged at submit
 * (`offerFor`, memory's `offerFor`). Undefined when nothing is missing or the submit cannot judge the room.
 */
const waitingForOf = (
  deps: SubmitGenerationDeps,
  request: GenerationRequest,
  drafts: readonly JobDraft[],
): SubmitResult['waitingFor'] => {
  if ((request.ifNotLoaded ?? 'wait') !== 'wait' || deps.offerFor === undefined) {
    return undefined;
  }
  const missing = missingParts(deps, drafts, 'held') ?? [];
  if (missing.length === 0) {
    return undefined;
  }
  const keys = missing.map((part) => part.key);
  const { offer, room } = deps.offerFor(keys);
  return { keys, offer, room };
};

/** The LoRAs a request names, settled by the catalog; none when the request names none. */
const settleLoras = async (
  deps: SubmitGenerationDeps,
  manifest: Manifest,
  request: GenerationRequest,
): Promise<Awaited<ReturnType<LoraCatalog['resolve']>>> =>
  (request.loras?.length ?? 0) === 0
    ? { loras: [], warnings: [] }
    : await deps.resolveLoras(manifest, request.loras ?? []);

/** What `generate.submit` answers: the turn, its jobs, the cached ones, the warnings and what a waiting submit waits for. */
export const answerOf = (
  turn: Turn,
  { drafts, warnings, waitingFor, ownReads }: Prepared,
): SubmitResult => ({
  turnId: turn.id,
  jobIds: drafts.map((draft) => draft.job.jobId),
  cached: drafts.flatMap((draft): SubmitResult['cached'] =>
    draft.cached === undefined ? [] : [{ jobId: draft.job.jobId, frameId: draft.cached.id }],
  ),
  warnings: [...warnings],
  ...(waitingFor === undefined ? {} : { waitingFor }),
  ...(ownReads.length === 0 ? {} : { ownReads: [...ownReads] }),
});

/** The files the engine reads itself in the jobs that run (a cached seed runs nothing), each once. */
const ownReadsOf = (deps: SubmitGenerationDeps, drafts: readonly JobDraft[]): string[] => [
  ...new Set(
    drafts
      .filter((draft) => draft.cached === undefined)
      .flatMap((draft) => deps.ownFilesOf?.(draft.job) ?? []),
  ),
];

/** A request checked, settled and drafted, with nothing stored yet: what a submit and a raise both store. */
export interface Prepared {
  /** The request the jobs were drafted from: its pictures of another project already follow in as assets. */
  readonly request: GenerationRequest;
  readonly drafts: readonly JobDraft[];
  readonly warnings: readonly string[];
  readonly waitingFor: SubmitResult['waitingFor'];
  readonly ownReads: readonly string[];
  /** The card every job makes a version of, when the request is an `asVersion` one; none for a batch (a cached seed stays in its own card). */
  readonly cardId: CardId | undefined;
}

/** What differs between a new request and a raise of one: the card its jobs join and the seeds a random draw must avoid. */
export interface SubmissionPlan {
  readonly versionOf: (request: GenerationRequest) => VersionBase;
  readonly held?: ReadonlySet<number>;
}

/**
 * Every check of a request and its drafts, in the order refusals are owed, up to the point where something would be stored: the
 * project, thread, model and engine, the cloud's refusals, the manifest, the folder, the card, the LoRAs, the model files, the
 * memory and the pictures that follow. A submit and `generate.more` both run it; a refusal stores nothing.
 */
export const prepareSubmission = async (
  deps: SubmitGenerationDeps,
  asked: GenerationRequest,
  caller: SubmitCaller | undefined,
  plan: SubmissionPlan,
): Promise<Prepared> => {
  const context = loadContext(deps, asked, caller);
  if ((await deps.folderGone?.(context.project)) === true) {
    throw conflictRefusal(
      'folder-missing',
      `The output folder of project "${context.project.name}" was not found: point the project at its folder before generating`,
      { projectId: context.project.id },
    );
  }
  const version = plan.versionOf(asked);
  const resolvedLoras = await settleLoras(deps, context.adapter.manifest, asked);
  const files = resolveModelFiles(
    context.adapter.manifest,
    deps.chosenVariants?.(asked.model) ?? {},
  );
  const settled = {
    loras: resolvedLoras.loras,
    files,
    cardId: version.cardId,
    batch: version.batch,
    held: plan.held ?? new Set<number>(),
    // read once: the pictures that follow in below are the same bytes, so the boxes hold for the second drafting
    areas: await areaPassesOf(deps.readMaskChannel, asked, {
      texts: deps.areaTexts?.(asked.projectId) ?? areaTextsOf(),
      areaEdit: editsArea(context.adapter.manifest, asked),
    }),
  };
  const checked = draftJobs(deps, context, asked, settled);
  await refuseMissingFiles(deps, asked.model, files, checked.drafts);
  refuseNotLoaded(deps, asked, checked.drafts);
  // the limit is the last refusal and the first that reads a provider: it stands before anything is stored
  const { remote } = context.adapter.manifest;
  const price = await judgeRequest(
    deps.spend,
    remote === undefined ? undefined : { model: asked.model, remote },
    checked.drafts,
  );
  // past every refusal, the pictures of another project become assets of this one, and the turn and the jobs name those
  const request = await followImages(deps.followRefs, asked);
  const drafted = request === asked ? checked : draftJobs(deps, context, request, settled);
  const drafts = withEstimates(price, drafted.drafts, remote?.sizes);
  return {
    request,
    drafts,
    warnings: [...drafted.warnings, ...resolvedLoras.warnings, ...version.warnings],
    waitingFor: waitingForOf(deps, request, drafts),
    // builds each job's graph, which may throw: before anything is stored, so a refused submit leaves no job running
    ownReads: ownReadsOf(deps, drafts),
    cardId: version.batch === true ? undefined : version.cardId,
  };
};

/**
 * Builds the `generate.submit` use case: checks the request
 * against the model's manifest, settles it (profile, size, steps, cfg, negative, dialect),
 * makes one job per seed, answers a seed from the cache when an active frame has its key
 * (`force` skips that), stores the turn and its jobs, announces them and hands the new
 * ones to the executor. Nothing is stored when any check fails.
 * @throws {AppError} `NOT_FOUND` (project, thread, model, image ref), `INVALID_INPUT` (a
 * thread of another project), `UNSUPPORTED_BY_MODEL` (the manifest refuses the request: `details { reason, mode, issues }`, `reason` the first issue's code, `mode-takes-no-lora` for LoRAs on a mode whose graph has no place for them),
 * for LoRAs `NOT_FOUND` (no such file),
 * `INVALID_INPUT` (listed twice) and `UNSUPPORTED_BY_MODEL` (a file made for another model); `CONFLICT`
 * (`details.reason` `folder-missing`, `projectId`) when the project holds frames and its folder is gone from the disk (asked now, not
 * from the list's kept answer), (`model-files`) when a chosen model file is missing and some seed must run;
 * `MODEL_NOT_LOADED` when the parts are not in memory and the request refuses that.

 * The model files: `resolveModelFiles` settles the variant of each role from `chosenVariants` and puts it,
 * with its sha256, into every `ResolvedJob.files` — so it is in the frame key, and a queued job keeps its variant.

 * `asVersion`: the base (`init`, else the first ref) must be an active frame of the project; every job then carries its
 * card (`ResolvedJob.cardId`, `Job.cardId`) and the new frame joins it. A base of another project drops the flag with a warning;
 * the turn never stores it. A cached seed in that card, asked by the user, becomes the card's main (`takeCachedMain`).
 * A request of several seeds with no base founds a card at submit (`requestCardOf`): every job that runs carries it with `batch`, and
 * the frames of the request fill it, the first to finish as its main.
 */
export const makeSubmitGeneration =
  (deps: SubmitGenerationDeps): SubmitGeneration =>
  (asked, caller) =>
    Promise.try(async () => {
      const prepared = await prepareSubmission(deps, asked, caller, {
        versionOf: (request) => requestCardOf(deps, request),
      });
      const { request, drafts, warnings, cardId } = prepared;
      const turn: Turn = {
        kind: 'generate',
        id: deps.ids.next('turn'),
        projectId: request.projectId,
        threadId: request.threadId,
        author: request.author ?? 'user',
        createdAt: deps.clock.now().toISOString(),
        request: storedOf(request),
        jobIds: drafts.map((draft) => draft.job.jobId),
      };
      await takeCachedMains(deps, drafts, { cardId, author: turn.author });
      deps.turns.insert(turn);
      deps.bus.publish({ type: 'turn.created', data: turn });
      for (const id of announceJobs(deps, insertJobs(deps, drafts, turn, warnings))) {
        deps.enqueue(id);
      }
      return answerOf(turn, prepared);
    });
