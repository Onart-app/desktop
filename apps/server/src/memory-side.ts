/**
 * The model memory's routes: the core memory service over
 * the bridge the queue reads (`memory-bridge.ts`), the parts it is given (`memory-parts.ts`), the targets it is asked for
 * (`memory-targets.ts`) and the acts (`memory-acts.ts`). Nothing here decides a policy: the room, the causes, the idle steps
 * and the lane are `core/memory`'s, and the queue's gate and recovery are `core/queue`'s.
 */
import { makeOsCpuProbe, systemClock, systemTimers } from '@onart/infra';
import { makeMemoryService } from '@onart/core';

import { makeActs } from './memory-acts.ts';
import { helperHolders } from './memory-running-helpers.ts';
import { makeOneOffHelpers } from './memory-one-off-helpers.ts';
import {
  llmMeasuresOf,
  llmResidency,
  makePartBuilders,
  memoryConfigOf,
  modelPartsOf,
  modelPartsOnGpuOf,
} from './memory-parts.ts';
import { memorySettingsOf } from './settings-memory.ts';
import { makeTargets } from './memory-targets.ts';

import type { Acts, Holding } from './memory-acts.ts';
import type { OneOffHelpers } from './memory-one-off-helpers.ts';
import type { ChosenRestorer, LlmMeasures, PartBuilderDeps, PartBuilders } from './memory-parts.ts';
import type { AnonymousScope } from './anonymous-scope.ts';
import type { WorkSide } from './work-side.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type {
  ChosenPart,
  EventBus,
  HelperCatalog,
  JobRepository,
  ManageEnvironment,
  MemoryProbe,
  MemoryService,
  ProcessMemory,
  Scheduler,
} from '@onart/core';
import type {
  JobId,
  LoadType,
  MemoryPartKey,
  MemorySettings,
  ModelId,
  ModelMemory,
  EnginePostProcessKind,
  HelperKind,
  PostProcessHelper,
  Side,
} from '@onart/contracts';
import { HELD_POSTPROCESS_KINDS, partLoadType, presenceStateOf } from '@onart/contracts';

/** The studio's CPU probe: the load the status answers carry (`cpuLoadPct`). */
const cpuProbe = makeOsCpuProbe();

/** What `memory.status` asks once the router has named every model of a `peek` (`MemoryStatusInput` with `installed` resolved). */
export interface MemoryStatusQuery {
  readonly models?: readonly ModelId[] | undefined;
  readonly peek?: readonly ModelId[] | undefined;
}

/** The routes of the memory: `memory.status | cancel`, the acts (`memory.load | unload`, the `system.*` aliases) and the submits' view. */
export interface MemoryRoutes extends Acts {
  /**
   * `memory.status`: a reading. From the user's client (`fromUser`: the SPA, the shell) `models` names the chosen set of the
   * studio, kept until the next call names others. From any other caller (an agent, the CLI) `models` only
   * narrows the answer to those models' parts (they are listed even when the user did not choose them) and leaves the
   * user's chosen set as it was. `peek` (any caller) is that same read for the models it names, with no cap: it chooses nothing.
   */
  readonly status: (
    input: MemoryStatusQuery,
    fromUser: boolean,
    side?: Side,
  ) => Promise<ModelMemory>;
  /** `memory.cancel`: stops one part's queued or running load. */
  readonly cancel: (key: MemoryPartKey) => { cancelled: boolean };
  /**
   * Tables the part of the restorer a press chose, so its job can load it: a restorer has no default model and the settings may pick none
   * (the first installed one runs), so the memory learns the file from the press that names it.
   */
  readonly noteRestorer: (restorer: ChosenRestorer) => void;
  /**
   * Tables the parts of the helper a press chose for its job, before the job is queued: a helper a call names is no pick, and its
   * job fails `unknown-part` unless the memory knows its parts. The pick never changes. The job carries the helper from its submit on.
   */
  readonly noteHelper: (kind: HelperKind, helper: PostProcessHelper) => void;
  /** Ends when the read the start began (the environment's state, told to the service) has been told: the stop awaits it before the database closes. */
  readonly settled: () => Promise<void>;
  /** The submits' view: what is held and loading, and the offer for the parts a submit waits for. */
  readonly submit: {
    readonly held: () => ReadonlySet<MemoryPartKey>;
    readonly loading: () => ReadonlySet<MemoryPartKey>;
    readonly offerFor: MemoryService['offerFor'];
    /** The «Автоматично» switches, read live: a submit does not refuse the parts of a type that loads by itself. */
    readonly autoLoad: () => MemorySettings['autoLoad'];
    /**
     * Runs a submit on a fresh reading of the memory (the bridge adopts it; the chosen set is brought up to date). The submit's
     * model keeps its rows in the table until `run` ends, i.e. until the job is enqueued and its demand holds them: a status
     * poll of the user's in between cannot forget them, which would fail the job `unknown-part`.
     */
    readonly during: <T>(model: ModelId | undefined, run: () => Promise<T>) => Promise<T>;
  };
}

/** What the memory is built from: the work side (the bridge, the scheduler, the engines, the settings), the LLM and the probes. */
interface MemoryInputs {
  side: WorkSide;
  llm: WiredLlm;
  bus: EventBus;
  /** The studio's RAM probe (the same one the status answers read). */
  ram: MemoryProbe;
  /** The studio's process table: what its own processes hold in RAM (`ram.onartMb`). */
  processes: ProcessMemory;
  /** Notes which side used a part last, so the other side reads its name withheld, and holds each side's chosen models. */
  scope: Pick<AnonymousScope, 'noteUse' | 'chosen'>;
  /** The job rows: the running job's parts are the ones in use (`setUse`). */
  jobs: Pick<JobRepository, 'findRecord' | 'list'>;
  /**
   * The model services: the environment's state at start is why the status says there is no engine to start (its changes arrive as
   * events); the helper catalog names the model a procedure would run.
   */
  modelServices: {
    environment: Pick<ManageEnvironment, 'status'>;
    helperHub: { catalog: Pick<HelperCatalog, 'snapshot'> };
  };
}

/** The job whose parts are in use now: its id and the parts it needs. */
interface RunningUse {
  readonly jobId: JobId;
  readonly keys: readonly MemoryPartKey[];
}

/** The use of the running job `running` as the job rows name it (`undefined` for a job whose row is gone). */
const runningUseOf = (
  running: JobId,
  jobs: Pick<JobRepository, 'findRecord'>,
  partsOfJob: WorkSide['partsOfJob'],
): RunningUse | undefined => {
  const record = jobs.findRecord(running);
  if (record === undefined) return undefined;
  return {
    jobId: running,
    keys: partsOfJob(record.resolved, record.postprocess).map((part) => part.key),
  };
};

/**
 * Marks the running job's parts as in use in the service (`setUse`): an unload of them is refused `in-use`. The
 * parts of a job that ended are unmarked; `inUse` is what is marked now.
 */
const markUseOf = (
  service: MemoryService,
  inUse: Set<MemoryPartKey>,
  running: RunningUse | undefined,
  noteUse: AnonymousScope['noteUse'],
): void => {
  const now = running?.keys ?? [];
  for (const key of inUse) {
    if (!now.includes(key)) {
      service.setUse(key, null);
      inUse.delete(key);
    }
  }
  if (running === undefined) return;
  for (const key of now) {
    service.setUse(key, { kind: 'job', jobId: running.jobId, loras: 0 });
    noteUse(key, running.jobId);
    inUse.add(key);
  }
};

/**
 * The marker of the running job's use: each call marks the parts of the job running now and frees the last job's. A job's parts
 * are read when its id is first seen, so a setting flipped during the run does not move the mark.
 */
const useMarkerOf = (
  service: MemoryService,
  scheduler: Scheduler,
  reads: {
    jobs: Pick<JobRepository, 'findRecord'>;
    partsOfJob: WorkSide['partsOfJob'];
    noteUse: AnonymousScope['noteUse'];
  },
): (() => void) => {
  const { jobs, partsOfJob, noteUse } = reads;
  const inUse = new Set<MemoryPartKey>();
  let started: RunningUse | undefined;
  return () => {
    const running = scheduler.status().running;
    if (running === null) started = undefined;
    else if (started?.jobId !== running) started = runningUseOf(running, jobs, partsOfJob);
    markUseOf(service, inUse, started, noteUse);
  };
};

/** A procedure's parts, on the engine of the first chosen model (or of the first model the studio knows). */
const postPartsOfChosen = (
  parts: PartBuilders,
  chosenModels: ReadonlySet<ModelId>,
  kind: EnginePostProcessKind,
): ChosenPart[] => parts.postProcessParts(kind, chosenModels.values().next().value);

/** Each part once, by key: the first one named stands. */
const uniqueByKey = (chosen: readonly ChosenPart[]): ChosenPart[] => [
  ...new Map(chosen.map((part) => [part.spec.key, part])).values(),
];

/**
 * One model's chosen parts, none when its plan cannot be read (an unknown model, an engine not set up, a model with no mode
 * that needs no picture): a poll of the window must not fail for it, and the load of that model says why it cannot go.
 */
const partsOfChosenModel = (parts: PartBuilders, model: ModelId): ChosenPart[] => {
  try {
    return parts.chosenOf(model);
  } catch {
    return [];
  }
};

/**
 * The chosen parts of the named models, both procedures over the settings' pick (always chosen), the parts of the helpers jobs carry
 * (`oneOff`: a helper chosen for one call is no pick, but its job must find its parts) and the LLM.
 */
const chosenPartsOf = (
  parts: PartBuilders,
  chosenModels: ReadonlySet<ModelId>,
  oneOff: readonly ChosenPart[],
): ChosenPart[] =>
  uniqueByKey([
    ...[...chosenModels].flatMap((model) => partsOfChosenModel(parts, model)),
    ...HELD_POSTPROCESS_KINDS.flatMap((kind) => postPartsOfChosen(parts, chosenModels, kind)),
    ...oneOff,
    ...parts.llmChosen(),
  ]);

/** A reading narrowed to the named models' parts (a part with no model — the LLM, the procedures' — stays). */
const narrowedTo = (reading: ModelMemory, named: readonly ModelId[]): ModelMemory => ({
  ...reading,
  parts: reading.parts.filter(
    (part) => part.models.length === 0 || part.models.some((model) => named.includes(model)),
  ),
});

/**
 * Brings the table to both sides' chosen sets (each side reads only its own: the side view), plus the models of the
 * submits in flight and `also`: models a call names without choosing them (an agent's read).
 */
const chooserOf =
  (
    service: MemoryService,
    parts: PartBuilders,
    scope: Pick<AnonymousScope, 'chosen'>,
    reads: { submitting: ReadonlyMap<ModelId, number>; oneOff: OneOffHelpers },
  ) =>
  (also: readonly ModelId[] = []): void => {
    const both = [scope.chosen('normal'), scope.chosen('session'), reads.submitting.keys(), also];
    service.choose(
      chosenPartsOf(parts, new Set(both.flatMap((models) => [...models])), reads.oneOff.parts()),
    );
  };

/** What the `memory.status` route reads and moves: each side's chosen set, the service's reading and the table's choice. */
interface StatusDeps {
  chosen: (side: Side) => Set<ModelId>;
  refresh: (model?: ModelId, also?: readonly ModelId[]) => Promise<ModelMemory>;
  choose: (also?: readonly ModelId[]) => void;
}

/**
 * `memory.status` (see `MemoryRoutes.status`): the user's `models` set the chosen set of the side his window shows; an
 * agent's `models` and anyone's `peek` only narrow the answer to the models looked at.
 */
const statusRouteOf =
  ({ chosen, refresh, choose }: StatusDeps): MemoryRoutes['status'] =>
  async (input, fromUser, side = 'normal') => {
    const named = input.models;
    const looked = input.peek ?? (fromUser ? undefined : named);
    if (looked === undefined) {
      if (named !== undefined) {
        const chosenModels = chosen(side);
        chosenModels.clear();
        for (const model of named) chosenModels.add(model);
      }
      return { ...(await refresh()), cpuLoadPct: cpuProbe.read() };
    }
    const reading = await refresh(undefined, looked);
    // The table goes back to the user's chosen set, so his window does not list what was only looked at.
    choose();
    return { ...narrowedTo(reading, looked), cpuLoadPct: cpuProbe.read() };
  };

/** Idle step 2 of an engine part stops the engine: the queue refuses while a job runs, which leaves the process as it is. */
const stopIdleEngine = (scheduler: Scheduler) => async (): Promise<void> => {
  await scheduler.stopEngines().catch(() => undefined);
};

/** Every act that reaches the engine waits for a turn on the lane, where `atTurn` brings the parts' use up to date. */
const gpuTurnOf = (
  scheduler: Scheduler,
  atTurn: () => void,
): Parameters<typeof makeMemoryService>[0]['turn'] => ({
  held: scheduler.held,
  run: (act, options) =>
    scheduler.act((signal) => {
      atTurn();
      return act(signal);
    }, options),
});

/**
 * Counts `models` in `submitting` while `run` goes: their rows stay in the table through a status poll of the window in
 * between. Two holds of one model count twice.
 */
const holdingOf =
  (submitting: Map<ModelId, number>): Holding =>
  async (models, run) => {
    for (const model of models) submitting.set(model, (submitting.get(model) ?? 0) + 1);
    try {
      return await run();
    } finally {
      for (const model of models) {
        const left = (submitting.get(model) ?? 1) - 1;
        if (left > 0) submitting.set(model, left);
        else submitting.delete(model);
      }
    }
  };

/** `MemoryRoutes.submit.during`: holds the submit's model while it reads memory and runs. */
const duringOf =
  (
    holding: Holding,
    refresh: (model?: ModelId) => Promise<ModelMemory>,
  ): MemoryRoutes['submit']['during'] =>
  async (model, run) => {
    if (model === undefined) {
      await refresh();
      return run();
    }
    return holding([model], async () => {
      await refresh(model);
      return run();
    });
  };

/** What a submit reads of the memory (`MemoryRoutes.submit`). */
const submitRoutesOf = (
  { bridge, settings }: Pick<WorkSide, 'bridge' | 'settings'>,
  service: MemoryService,
  during: MemoryRoutes['submit']['during'],
): MemoryRoutes['submit'] => ({
  held: () => bridge.partMemory.held(),
  loading: () => bridge.partMemory.loading(),
  offerFor: (keys) => service.offerFor(keys),
  autoLoad: () => memorySettingsOf(settings.config()).autoLoad,
  during,
});

/**
 * Tells the service the state the engine's environment is in now, off the first request (its changes arrive as events). An
 * environment that does not answer leaves the state unknown: the status names no reason until an event does. The returned read
 * never rejects and ends when the state is told: the stop awaits it, since the telling publishes an event.
 */
const knowInstall = (
  service: MemoryService,
  environment: Pick<ManageEnvironment, 'status'>,
): Promise<void> =>
  environment.status().then(
    (status) => {
      service.setInstall(presenceStateOf(status));
    },
    () => undefined, // unknown is the state the service starts in; nothing is lost
  );

/** The memory service over the work side, the LLM and the probes; `atTurn` runs when an act takes its turn on the lane. */
const serviceOf = (
  inputs: Pick<MemoryInputs, 'side' | 'llm' | 'bus' | 'ram' | 'processes'>,
  measures: LlmMeasures,
  atTurn: () => void,
  nameOf: PartBuilders['nameOfKey'],
): MemoryService => {
  const { side, llm, bus, ram, processes } = inputs;
  const { bridge, scheduler, settings, gpu } = side;
  return makeMemoryService({
    clock: systemClock,
    timers: systemTimers,
    events: bus,
    gpu,
    ram,
    processes,
    engine: bridge.engine,
    llm: llmResidency(llm, measures),
    config: memoryConfigOf(settings, bus),
    demand: scheduler.demand,
    turn: gpuTurnOf(scheduler, atTurn),
    stopEngine: stopIdleEngine(scheduler),
    nameOf,
  });
};

/** The helper's start asks its room at its own turn, when the job it waited for is over. */
const bindLlmRoom = (llm: WiredLlm, service: MemoryService, markUse: () => void): void => {
  llm.room.current = (needMb) => {
    markUse();
    return service.makeRoomForLlm(needMb);
  };
  llm.room.withinCap = (needMb) => service.llmWithinVramCap(needMb);
};

/** The part builders over the work side and the LLM, with what the helper holders and the LLM's measures give them. */
const buildersOf = (
  side: WorkSide,
  llm: WiredLlm,
  given: Pick<PartBuilderDeps, 'restorer' | 'running' | 'measures'>,
): PartBuilders =>
  makePartBuilders({
    ...given,
    bridge: side.bridge,
    adapters: side.adapters,
    setup: side.setup,
    settings: side.settings,
    llm,
    modelParts: modelPartsOf(side),
    modelPartsOnGpu: modelPartsOnGpuOf(side),
    chosenVariants: side.chosenVariants,
  });

/** The target reader over the work side; the procedures' parts follow the normal side's choice, as agents read it. */
const targetsOf = (
  { adapters, setup, missingFiles, chosenVariants }: WorkSide,
  parts: PartBuilders,
  scope: Pick<AnonymousScope, 'chosen'>,
) =>
  makeTargets({
    adapters,
    setup,
    parts,
    missingFiles,
    chosenVariants,
    postKeys: (kind) =>
      postPartsOfChosen(parts, scope.chosen('normal'), kind).map((part) => part.spec.key),
  });

/**
 * The memory's routes over the service: built once the scheduler and the LLM runtime exist. The chosen set is the models the
 * panel named (`memory.status`) and the ones a load named since, both procedures (always), and the LLM while its server
 * has a model. The service is bound into the bridge the queue reads.
 */
export const buildMemory = ({
  side,
  llm,
  bus,
  ram,
  processes,
  jobs,
  modelServices,
  scope,
}: MemoryInputs): MemoryRoutes => {
  const { bridge, scheduler, settings } = side;
  const measures = llmMeasuresOf(llm);
  const helpers = helperHolders(modelServices.helperHub.catalog, settings);
  const parts = buildersOf(side, llm, { ...helpers.deps, measures });
  const service = serviceOf(
    { side, llm, bus, ram, processes },
    measures,
    () => {
      markUse();
    },
    (key) => parts.nameOfKey(key),
  );
  bridge.bind(service);
  const installKnown = knowInstall(service, modelServices.environment);
  /** The running job's parts as in use, the last job's free: judged at a turn, not as the last status poll left them. */
  const markUse = useMarkerOf(service, scheduler, {
    jobs,
    partsOfJob: side.partsOfJob,
    noteUse: scope.noteUse,
  });
  bindLlmRoom(llm, service, markUse);
  /** The models of the submits between their reading and their enqueue and of the loads in the same gap, counted. */
  const submitting = new Map<ModelId, number>();
  const holding = holdingOf(submitting);
  const oneOff = makeOneOffHelpers(jobs, parts);
  const choose = chooserOf(service, parts, scope, { submitting, oneOff });
  /**
   * The service's fresh reading, adopted by the bridge (the queue's synchronous `held` reads it). A submit (`model` given) also
   * notes its model's parts, so `offerFor` knows their sizes; `also` is the same for the models an agent's status names.
   */
  // the load type of each part the last reading listed: a stored place is cleared by the type its part has, not its key's role
  let loadTypes = new Map<string, LoadType>();
  side.partTypes.current = (key) => loadTypes.get(key);
  const refresh = async (model?: ModelId, also: readonly ModelId[] = []): Promise<ModelMemory> => {
    // the parts below are built from the catalog's answer, synchronously; one that cannot be read leaves the last, never the window
    await helpers.read().catch(() => undefined);
    if (model !== undefined) {
      parts.noteModel(model);
    }
    choose(model === undefined ? also : [model, ...also]);
    markUse();
    const status = await service.status({ fresh: model !== undefined });
    bridge.adopt(status);
    loadTypes = new Map(status.parts.map((part) => [part.key, partLoadType(part)] as const));
    return status;
  };
  const acts = makeActs({
    service,
    bridge,
    targets: targetsOf(side, parts, scope),
    clock: systemClock,
    refresh,
    modelOfKey: (key) => parts.modelOfKey(key),
    chosenOf: (actor) => scope.chosen(actor.side ?? 'normal'),
    choose,
    holding,
    llm: llm.runtime,
  });
  return {
    ...acts,
    status: statusRouteOf({ chosen: (side) => scope.chosen(side), refresh, choose }),
    cancel: (key) => ({ cancelled: service.cancel(key) }),
    noteRestorer: helpers.noteRestorer(choose),
    noteHelper: oneOff.noteWith(choose),
    submit: submitRoutesOf(side, service, (model, run) =>
      oneOff.during(() => duringOf(holding, refresh)(model, run)),
    ),
    settled: () => installKnown,
  };
};
