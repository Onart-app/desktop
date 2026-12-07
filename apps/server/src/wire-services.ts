import { buildModelServices } from './model-services.ts';
import { startLlmRuntime } from './llm-runtime.ts';
import { buildLoras } from './loras.ts';
import { startMcpRuntime } from './mcp-runtime.ts';
import { noProcesses } from './memory-processes.ts';
import { buildMemory } from './memory-side.ts';

import type { StudioConfig } from './config.ts';
import type { WiredLlm } from './llm-runtime.ts';
import type { WiredMcp } from './mcp-runtime.ts';
import type { MemoryRoutes } from './memory-side.ts';
import type { WiredLoras } from './loras.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { ModelServices } from './model-services.ts';
import type { Stores } from './stores.ts';
import type { buildWorkSide } from './work-side.ts';
import type { WireContext } from './wire.ts';
import type { MemoryProbe, EventBus } from '@onart/core';
import type { ProcessMemoryReader, StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/** What {@link buildServices} is built from: the open studio, the work side and the tests' doors. */
export interface ServiceInputs {
  config: StudioConfig;
  layout: RuntimeLayout;
  database: StudioDatabase;
  stores: Stores;
  bus: EventBus;
  log: Logger;
  side: Awaited<ReturnType<typeof buildWorkSide>>;
  overrides: Pick<
    WireContext,
    | 'loras'
    | 'installer'
    | 'models'
    | 'hub'
    | 'helpers'
    | 'deletion'
    | 'llm'
    | 'mcp'
    | 'folderMeter'
    | 'moveFiles'
    | 'processes'
  >;
  /** The port the listener holds now: the child's `ONART_URL`. */
  listeningPort: () => number;
  /** The studio's ONE memory probe. */
  memory: MemoryProbe;
}

/** The studio's two child-process runtimes, over the same inputs: the llama-server's and the MCP server's. */
const startRuntimes = async (
  inputs: ServiceInputs,
  doors: Pick<ServiceInputs['overrides'], 'llm' | 'mcp'>,
): Promise<{ llm: WiredLlm; mcp: WiredMcp }> => {
  const { config, layout, database, bus, log, side, overrides, listeningPort } = inputs;
  const { gpu, scheduler, settings } = side;
  const llm = await startLlmRuntime(
    {
      config: settings.config,
      layout,
      dataDir: config.dataDir,
      database,
      scheduler,
      bus,
      gpu,
      log,
      roots: overrides.hub?.roots,
      sessionLogs: side.session.sessionLogs,
      overrides: doors.llm,
    },
    side.llmHooks,
  );
  const mcp = await startMcpRuntime(
    {
      config: settings.config,
      layout,
      dataDir: config.dataDir,
      bus,
      log,
      listeningPort,
      overrides: doors.mcp,
    },
    side.mcpHooks,
  );
  return { llm, mcp };
};

/**
 * The services over the work side: the LoRA catalog, the studio's llama-server runtime (a llama-server a crashed studio
 * or the retired `llm-start.cmd` left is ended at boot; nothing is started), the MCP server runtime (a leftover child
 * is ended by its record; the server starts when `agent.mcp.enabled` is on) and the model services, which share
 * one download chain, one Hugging Face client and one picture index; and the memory's routes over them, with the reader of the
 * process table they read (the stop of the work ends it).
 */
export const buildServices = async (
  inputs: ServiceInputs,
): Promise<{
  loras: WiredLoras;
  llm: WiredLlm;
  mcp: WiredMcp;
  modelServices: ModelServices;
  modelMemory: MemoryRoutes;
  processes: ProcessMemoryReader;
}> => {
  const { config, layout, database, stores, bus, log, side, overrides, memory } = inputs;
  const { adapters, settings, setup, gpu, scheduler } = side;
  // what is left of the doors after the runtimes took theirs: the installer, models, hub and deletion go to the model, hub and storage services
  const { loras: lorasDoor, processes: tableDoor, ...runtimeAndModelServices } = overrides;
  const { llm: llmDoor, mcp: mcpDoor, ...modelServicesOverrides } = runtimeAndModelServices;
  const loras = buildLoras({
    config: settings.config,
    dataDir: config.dataDir,
    database,
    adapters,
    log,
    overrides: lorasDoor,
  });
  const { llm, mcp } = await startRuntimes(inputs, { llm: llmDoor, mcp: mcpDoor });
  const modelServices = buildModelServices({
    overrides: modelServicesOverrides,
    config,
    layout,
    settings,
    stores,
    database,
    setup,
    adapters,
    scheduler,
    bus,
    log,
    loras,
    llm,
    gpu,
    registered: side.registered,
    templates: side.templates,
    localModels: side.localModels,
    gguf: side.gguf,
    nobg: side.nobg,
    chosenVariants: side.chosenVariants,
    cachedPresence: side.cachedPresence,
    decoderFacts: side.decoderFacts,
    hardware: side.hardware,
    memory,
    engineHolds: async () => {
      const reading = await side.bridge.engine.memory();
      return reading.held.length > 0 || reading.untracked.length > 0;
    },
  });
  // the purge of the holds a stopped studio left runs beside the start, never before it (its errors are logged inside)
  void modelServices.deletion.boot();
  // The memory's routes: the service over the bridge the scheduler reads, the LLM as a residency.
  const processes = (tableDoor ?? noProcesses)(log.child({ module: 'memory' }));
  const jobs = stores.jobs;
  const modelMemory = buildMemory({
    side,
    llm,
    bus,
    ram: memory,
    processes,
    jobs,
    modelServices,
    scope: side.session.scope,
  });
  // The memory's routes are built; nothing is loaded at start: the boot line says so, for the restart note the main session writes.
  log.child({ module: 'memory' }).info('models unloaded: nothing is loaded at start');
  return { loras, llm, mcp, modelServices, modelMemory, processes };
};
