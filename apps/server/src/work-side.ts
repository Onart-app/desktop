import { canRunOnCpu } from '@onart/contracts';
import {
  DEFAULT_QUEUE_SETTINGS,
  makeJobParts,
  makeJobTracker,
  makeLivePreviews,
  makeScheduler,
  procedureAdapter,
} from '@onart/core';
import {
  makeEngineDevices,
  makeEngineDevicesProbe,
  makeGpuProbe,
  makeNvidiaSmiProbe,
  randomIds,
  randomSeeds,
  systemClock,
  systemTimers,
} from '@onart/infra';

import { joinedAdapters, registryOf } from './adapters.ts';
import { buildSpendSide, spentThisMonth } from './cloud-spend.ts';
import { engineHomeOf } from './engine-home.ts';
import { ggufFlagOf, nobgFlagOf, runningPortOf } from './engine-node-list.ts';
import { buildEngineSide } from './engine-side.ts';
import { diffusionCardOf, trackGpu } from './gpu-budget.ts';
import { buildHardware } from './hardware.ts';
import { buildLocalPost } from './local-post.ts';
import { jobRoomOf } from './job-room.ts';
import { makeMemoryBridge } from './memory-bridge.ts';
import { effectiveRegistry } from './model-params.ts';
import { buildRunJob, sweepStale } from './run-side.ts';
import { memorySettingsOf } from './settings-memory.ts';
import type { RemoteModels } from './adapters.ts';
import type { PartTypesRef } from './settings-change.ts';
import { buildSettings } from './settings.ts';
import { submitSupport, variantPick } from './submit-support.ts';
import { buildLocalModels } from './local-models.ts';
import { buildTemplateCatalog } from './template-catalog.ts';

import type { AnonymousScope } from './anonymous-scope.ts';
import type { MemoryBridge } from './memory-bridge.ts';
import type { SessionLogs } from './session-logs.ts';
import type { EngineSetup } from './engines.ts';
import type { McpHooksRef } from './settings-agent.ts';
import type { LlmHooksRef } from './settings-llm.ts';
import type { SettingsStore } from './settings.ts';
import type { StudioConfig } from './config.ts';
import type { Stores } from './stores.ts';
import type { ChosenVariantsOf } from './submit-support.ts';
import type { WireContext } from './wire.ts';
import type {
  Manifest,
  ModelId,
  PostProcessWork,
  ResolvedJob,
  RunPlacement,
} from '@onart/contracts';
import type {
  AdapterRegistry,
  EventBus,
  GpuProbe,
  LivePreviews,
  RunSpend,
  Timers,
} from '@onart/core';
import type { Logger } from 'pino';

/** What the work side (jobs, engines, executor) is built from. */
interface WorkContext {
  stores: Stores;
  bus: EventBus;
  setup: EngineSetup;
  adapters: AdapterRegistry;
  log: Logger;
  config: StudioConfig;
  gpu: GpuProbe;
  timers: Timers;
  previews: LivePreviews;
  /** Where the movable parts of a model run, read for each job. */
  placement: (job: ResolvedJob) => RunPlacement;
  /** The variant chosen per role for a model, read at each submit and each warm-up. */
  chosenVariants: ChosenVariantsOf;
  /**
   * The anonymous session's ids: its jobs leave no trace in the engine. `noteUse` is told the parts a job will load as
   * soon as the lane reads them, so the other side reads their names withheld from the load on.
   */
  scope: Pick<AnonymousScope, 'hidden' | 'noteUse'>;
  /** Where the lines about the session's jobs go. */
  sessionLogs: SessionLogs;
}

/** The scheduler's settings: the defaults under the `queue` keys of `config.json`. */
const queueSettings = ({ queue }: StudioConfig) => ({
  ...DEFAULT_QUEUE_SETTINGS,
  minFreeVramMb: queue.minFreeVramMb,
  idleFreeMs: queue.idleFreeMinutes * 60_000,
  idleStopMs: queue.idleStopMinutes * 60_000,
});

/**
 * The generation side: the job tracker, the run of one job and the GPU-lane scheduler over the
 * engines. Jobs a previous run left unfinished are cancelled here.
 */
const buildWork = ({
  stores,
  bus,
  setup,
  adapters,
  log,
  config,
  gpu,
  timers,
  previews,
  placement,
  chosenVariants,
  scope,
  sessionLogs,
  settings,
  bridge,
  spend,
}: WorkContext & { settings: SettingsStore; bridge: MemoryBridge; spend: RunSpend }) => {
  const { jobs } = stores;
  const jobParts = makeJobParts({
    adapters,
    engines: setup.registry,
    ids: randomIds,
    seeds: randomSeeds,
    chosenVariants,
    placement,
  });
  /** The parts a job's graph loads, recorded with the engine that serves its model (memory's engine port reads them). */
  const partsOfJob = (resolved: ResolvedJob, postprocess?: PostProcessWork) => {
    // a procedure runs on the local engine whatever made the frame, so the parts it names are that engine's
    const adapter =
      postprocess === undefined
        ? adapters.get(resolved.model)
        : procedureAdapter(adapters, resolved.model);
    const kind = adapter?.manifest.engine;
    const parts = jobParts(resolved, postprocess);
    return kind === undefined ? parts : bridge.noteParts(kind, parts);
  };
  const queueLog = log.child({ module: 'queue' });
  const tracker = makeJobTracker({ jobs, bus, clock: systemClock });
  const runJob = buildRunJob(
    { stores, bus, setup, adapters, log, previews, placement, scope, sessionLogs, spend },
    tracker,
  );
  const scheduler = makeScheduler({
    run: runJob,
    tracker,
    jobs,
    engines: setup.registry,
    engineFor: (model) => {
      const adapter = adapters.get(model);
      return adapter && setup.registry.get(adapter.manifest.engine);
    },
    isRemoteModel: (model) => adapters.get(model)?.manifest.remote !== undefined,
    gpu,
    timers,
    clock: systemClock,
    bus,
    settings: queueSettings(config),
    partsOf: (id) => {
      const record = jobs.findRecord(id);
      const parts = record === undefined ? [] : partsOfJob(record.resolved, record.postprocess);
      // the lane reads a job's parts before it loads them: a session job's load must not name its model to the other side
      for (const part of parts) {
        scope.noteUse(part.key, id);
      }
      return parts;
    },
    memory: bridge.partMemory,
    config: { autoLoad: () => memorySettingsOf(settings.config()).autoLoad },
    activationMbOf: jobRoomOf(jobs, adapters),
    onError: (error, jobId) => {
      sessionLogs
        .of(queueLog, jobId)
        .error({ err: error, jobId }, 'the queue could not finish a step');
    },
  });
  sweepStale({ stores, adapters, spend, log }, tracker);
  return { scheduler, partsOfJob };
};

/**
 * The real GPU probe: nvidia-smi, and where it gives nothing (AMD, Intel) the running engine's own device list. The engine's
 * own process is not counted as foreign load.
 */
const buildGpuProbe = (setup: EngineSetup, log: Logger): GpuProbe =>
  makeGpuProbe(
    makeNvidiaSmiProbe({
      ownPids: () => {
        const pid = setup.status().pid;
        return pid === undefined ? [] : [pid];
      },
      onError: (error) => {
        log.debug({ err: error }, 'nvidia-smi gave no reading');
      },
    }),
    makeEngineDevicesProbe({
      devices: makeEngineDevices(),
      port: () => {
        const { state, port } = setup.status();
        return state === 'ready' || state === 'loading' ? port : undefined;
      },
    }),
  );

/** The probe tracked on the card the engine runs on, read from the live `engine.flags` at each reading. */
const trackEngineCard = (probe: GpuProbe, settings: Pick<SettingsStore, 'config'>) =>
  trackGpu(probe, () => diffusionCardOf(settings.config().engine?.flags));

/** Whether a model's text encoder may run on the CPU: some encoder variant of its manifest has `cpu`. */
const canRunsEncoderOnCpu = (manifest: Manifest | undefined): boolean =>
  manifest !== undefined && canRunOnCpu(manifest);

/** The live settings, with the hooks of the LLM and MCP runtimes, which `wire` binds once those exist. */
const buildLiveSettings = (
  inputs: Pick<WorkSideInputs, 'config' | 'bus' | 'network' | 'layout' | 'log' | 'stores'>,
  registered: AdapterRegistry,
) => {
  const { config, bus, network, layout, log, stores } = inputs;
  const manifestOf = (model: ModelId): Manifest | undefined => registered.get(model)?.manifest;
  // The LLM runtime needs the scheduler, which comes after the settings; the MCP runtime needs the bus and the layout.
  const llmHooks: LlmHooksRef = {};
  const mcpHooks: McpHooksRef = {};
  const partTypes: PartTypesRef = {};
  const settings = buildSettings(config, bus, {
    ...network,
    layout,
    canRunTextEncoderOnCpu: (model: ModelId) => canRunsEncoderOnCpu(manifestOf(model)),
    spent: () => spentThisMonth(stores.spend, 'image'),
    assistantSpent: () => spentThisMonth(stores.spend, 'assistant'),
    manifestOf,
    llmHooks,
    partTypes,
    mcpHooks,
    log: log.child({ module: 'settings' }),
  });
  return { settings, llmHooks, mcpHooks, partTypes };
};

/** What the settings, the engines and the work side are built from. */
type WorkSideInputs = Pick<
  WireContext,
  | 'config'
  | 'layout'
  | 'engines'
  | 'adapters'
  | 'gpu'
  | 'timers'
  | 'network'
  | 'missingFiles'
  | 'models'
  | 'stopping'
  | 'hardware'
  | 'templates'
  | 'now'
> & {
  stores: Stores;
  bus: EventBus;
  log: Logger;
  scope: Pick<AnonymousScope, 'hidden' | 'bindLane' | 'noteUse' | 'chosen'>;
  sessionLogs: SessionLogs;
};

/** Whether the running engine has our nobg node: its home's list, or the engine itself once it is up (the engines are built before this). */
const nobgOf = (
  live: {
    settings: { config: () => StudioConfig };
    layout: WorkSideInputs['layout'];
    bus: EventBus;
    stopping: AbortSignal;
  },
  setup: EngineSetup,
) => nobgFlagOf({ ...live, port: () => runningPortOf(setup.registry) });

/**
 * The catalog of templates, the registry as the adapters wrote it and the live settings, which judge against its manifests. The
 * catalog comes first, so it reads the engine folder through `live`, held before any catalog read.
 */
const buildCatalogAndSettings = async (
  inputs: Pick<
    WorkSideInputs,
    'config' | 'bus' | 'network' | 'layout' | 'log' | 'stopping' | 'stores' | 'now'
  >,
  given: WorkSideInputs['adapters'],
  door: WorkSideInputs['templates'],
) => {
  const { config, layout, log, bus } = inputs;
  const live: { settings?: SettingsStore } = {};
  const templates = await buildTemplateCatalog(door, log, bus, {
    engineHome: () => engineHomeOf(live.settings?.config() ?? config, layout),
    stopping: inputs.stopping,
  });
  const liveEngine = {
    settings: { config: () => live.settings?.config() ?? config },
    layout,
    bus,
    stopping: inputs.stopping,
  };
  const gguf = ggufFlagOf(liveEngine);
  const localModels = buildLocalModels({
    dataDir: config.dataDir,
    templates,
    bus,
    drawn: (ids) => inputs.stores.frames.modelsDrawn(ids),
    log: log.child({ module: 'local-models' }),
    gguf,
    signal: inputs.stopping,
    ...(inputs.now === undefined ? {} : { now: inputs.now }),
  });
  await localModels.load();
  // the models a provider's own catalog lists: the engines (built after the registry) say which, so the registry reads them through this slot
  const remote: RemoteModels = { adapters: () => [] };
  const registered = registryOf(given, layout, templates, {
    hasDoor: door !== undefined,
    locals: joinedAdapters(
      () => localModels.adapters(),
      () => remote.adapters(),
    ),
  });
  const side = buildLiveSettings(inputs, registered);
  live.settings = side.settings;
  localModels.bindFamilies(() => side.settings.config().models.families);
  return { templates, registered, localModels, gguf, remote, ...side };
};

/**
 * The live settings, the engines (built, never started), the adapter registry and the scheduler over them. The settings
 * come first: the model folders, the engine's yaml and the output-root policy read them at each use. A model may put its text
 * encoder on the CPU only if some encoder variant of its manifest has `cpu` (checked when the setting is written and again
 * for each job, against the job's own variant), and each job reads where it runs from the live settings.

 * The registry is read as the adapters wrote it: the catalog and the settings judge against its manifests (the recommended values);
 * everything that runs reads `adapters`, the same models with the user's `models.params` laid over.

 * Also what submit needs: `chosenVariants` (the live `models.variants`, read at each submit) and `missingFiles`
 * (the cheap stat-and-size guard over the model roots; `missingFiles` swaps it in a test, which passes `async () => []`
 * when its model files are not on disk).
 */
export const buildWorkSide = async ({
  stores,
  bus,
  log,
  config,
  layout,
  engines: buildEngines,
  adapters: given,
  gpu: gpuOverride,
  hardware: door,
  timers = systemTimers,
  network,
  stopping,
  scope,
  sessionLogs,
  ...overrides
}: WorkSideInputs) => {
  const catalog = await buildCatalogAndSettings(
    { config, bus, network, layout, log, stopping, stores, now: overrides.now },
    given,
    overrides.templates,
  );
  const { registered, settings, remote } = catalog;
  const side = { config, layout, bus, log, sessionLogs, stores, settings, remote };
  const { setup, decoders, followed } = await buildEngineSide(buildEngines, side, registered);
  const adapters = effectiveRegistry(registered, () => settings.config().models.params);
  const queueLog = log.child({ module: 'queue' });
  const tracked = trackEngineCard(gpuOverride ?? buildGpuProbe(setup, queueLog), settings);
  const pick = variantPick({ settings, bus, log, stopping, registered });
  const hardware = buildHardware({ settings, layout, log, door, tracked, registered, pick });
  // The engine's first start, on AMD and Intel before any reading: the hardware check's total, so `--reserve-vram` is passed too.
  followed.gpuTotalMb = () => tracked.lastGoodMb() ?? hardware.budgetMb();
  const bridge = makeMemoryBridge({ bus, registry: setup.registry, gpu: tracked.probe, decoders });
  followed.bridge = bridge;
  // The last good GPU total is kept from start (x16): the first reading is taken here, so the first submit already knows the GPU.
  await tracked.probe.read().catch(() => null);
  const previews = makeLivePreviews(systemClock);
  const support = submitSupport({
    settings,
    pick,
    registered,
    gpuBudgetMb: hardware.budgetMb,
    overrides,
  });
  // the prices, the monthly sum and the limit the paid calls are judged and recorded by
  const spend = buildSpendSide({ stores, adapters, settings, setup, stopping });
  const { scheduler, partsOfJob } = buildWork({
    stores,
    bus,
    setup,
    adapters,
    log,
    config,
    gpu: tracked.probe,
    timers,
    previews,
    ...support,
    scope,
    sessionLogs,
    settings,
    bridge,
    spend: spend.run,
  });
  followed.scheduler = scheduler;
  scope.bindLane(() => scheduler.status().llm);
  return {
    // the catalog of templates, the models of his own files, the registry as written and the live settings with their hooks
    ...catalog,
    nobg: nobgOf({ settings, layout, bus, stopping }, setup),
    adapters,
    setup,
    spend,
    gpu: tracked.probe,
    previews,
    queueLog,
    ...support,
    ...buildLocalPost(scheduler, { stores, bus, config, log, scope, sessionLogs }),
    partsOfJob,
    bridge,
    decoderFacts: decoders.facts,
    hardware,
    /** The scope and the session's log routing the work side was built with: the services reuse them. */
    session: { scope, sessionLogs },
  };
};

/** What the work side hands the rest of the wiring (`wire.ts`, the memory). */
export type WorkSide = Awaited<ReturnType<typeof buildWorkSide>>;
