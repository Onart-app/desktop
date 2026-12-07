/**
 * The engines of the work side: the context they are built from (where their states go, the session's log routing, the preview decoder of
 * a job's model) and the build itself.
 */
import { totalmem } from 'node:os';

import { checkAdapterEngines } from './adapters.ts';
import { buildPreviewDecoders } from './preview-decoders.ts';
import { memorySettingsOf } from './settings-memory.ts';

import type { MemoryBridge } from './memory-bridge.ts';
import type { PreviewDecoders } from './preview-decoders.ts';
import type { RemoteModels } from './adapters.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { SessionLogs } from './session-logs.ts';
import type { SettingsStore } from './settings.ts';
import type { Stores } from './stores.ts';
import type { WireContext } from './wire.ts';
import type { AdapterRegistry, EventBus, Scheduler } from '@onart/core';
import type { Logger } from 'pino';

/** What the work side hands the engine setup. */
export interface EngineSideInputs extends Pick<WireContext, 'config' | 'layout'> {
  bus: EventBus;
  log: Logger;
  sessionLogs: SessionLogs;
  stores: Pick<Stores, 'jobs'>;
  settings: SettingsStore;
  /** The slot the models of a provider's own catalog are told through: the registry was built before the engines. */
  remote: RemoteModels;
}

/** The bridge and the scheduler, built after the engines: the bridge hears every engine state, which the memory forgets parts by; the scheduler says whose job holds the lane, so the engine's output of a session job goes to the session's log. */
interface Followed {
  bridge?: MemoryBridge;
  scheduler?: Scheduler;
  /** The card's total VRAM of the last reading, in MB (the tracked GPU probe's): null until the first. */
  gpuTotalMb?: () => number | null;
}

/** Bytes in a MiB. */
const MIB = 1024 ** 2;

/** What the engine setup gets: the config as started, the config in force, where its states go, the session's logs and the decoders. */
const engineContext = (
  { config, layout, bus, log, sessionLogs, settings }: EngineSideInputs,
  followed: Followed,
  decoders: Pick<PreviewDecoders, 'ofJob'>,
): Parameters<EngineSetupFactory>[0] => {
  const engineLog = log.child({ module: 'engine' });
  return {
    dataDir: config.dataDir,
    firstPort: config.ports.engine,
    config,
    liveConfig: settings.config,
    layout,
    log,
    previewDecoderOf: decoders.ofJob,
    memory: () => {
      const { ramCapMb, vramCapMb } = memorySettingsOf(settings.config());
      return {
        caps: { ramMb: ramCapMb, vramMb: vramCapMb },
        totals: { ramMb: Math.round(totalmem() / MIB), vramMb: followed.gpuTotalMb?.() ?? null },
      };
    },
    session: {
      logs: sessionLogs,
      running: () => followed.scheduler?.status().running ?? null,
    },
    onState: (status) => {
      engineLog.info({ state: status.state, port: status.port, message: status.message }, 'engine');
      bus.publish({ type: 'engine.status', data: status });
      followed.bridge?.engineState(status);
    },
  };
};

/**
 * The engines (built, never started), checked against the adapters, with what the studio knows of the models' preview decoders (the driver
 * asks them for every generation's preview method) and the `followed` slot the bridge and the scheduler fill later.
 */
export async function buildEngineSide(
  buildEngines: EngineSetupFactory,
  inputs: EngineSideInputs,
  registered: AdapterRegistry,
) {
  const followed: Followed = {};
  const decoders = await buildPreviewDecoders({ ...inputs, adapters: registered });
  const setup = await buildEngines(engineContext(inputs, followed, decoders));
  checkAdapterEngines(registered, setup.registry);
  // the models a provider's own catalog lists are the engines' to say, and the registry reads them through this slot
  inputs.remote.adapters = setup.remoteAdapters ?? inputs.remote.adapters;
  return { setup, decoders, followed };
}
