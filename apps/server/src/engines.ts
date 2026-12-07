import { join } from 'node:path';

import { AppError, DOOR_REFUSAL, loaderTableOf } from '@onart/contracts';
import {
  COMFY_CLASSIC_LOADING_ARGS,
  COMFY_PREVIEW_ARGS,
  emptyFolder,
  flagsBeside,
  makeComfyEngine,
  makeComfySupervisor,
  makeStubEngine,
  memoryCapArgs,
  readEngineFlagNames,
  readEngineInstall,
  sweepEngineInputs,
  sweepEngineOutputs,
  syncResourcesAtStart,
  TORCH_BUILDS,
} from '@onart/infra';

import { engineHomeOf } from './engine-home.ts';
import { makeWriteEngineModelPaths } from './engine-model-paths.ts';
import { engineNodeList } from './engine-node-list.ts';
import { registryOver, remoteParts } from './remote-engines.ts';
import { engineFlagsToStart } from './settings-engine.ts';
import { previewMethodOf } from './settings-previews.ts';

import type { ServiceKeyCheck } from './cloud-check.ts';
import type { StudioConfig } from './config.ts';
import type { EngineFlagFacts } from './settings-engine.ts';
import type { SessionLogs } from './session-logs.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { EngineStatus, JobId, ModelAdapter, PreviewDecoderInfo } from '@onart/contracts';
import type {
  Engine,
  EngineEntry,
  EngineRegistry,
  EngineSupervisor,
  PriceReader,
} from '@onart/core';
import type { EngineFlagNames } from '@onart/infra';
import type { Logger } from 'pino';

/**
 * The ComfyUI slot of a running studio: the environment procedures take the
 * engine out of use while the installer works and put the result in, with no restart.
 */
export interface ComfySlot {
  /** Stops ComfyUI and puts the "unavailable" stand-in in its place, so no job can start it. */
  suspend(reason: string): Promise<void>;
  /**
   * Re-reads `install.json` and swaps in the engine it describes (a fresh supervisor, so a changed
   * lock is the new engine's lock), or the "not installed" stand-in; publishes the new `engine.status`.
   */
  reload(): Promise<void>;
  /** What the engine now in the slot knows of the extra start flags (`engine.flags`): the names its parser lists, the flags it runs with. */
  flags(): EngineFlagFacts;
}

/** The engines of a running studio and what `system.status` shows of the main one. */
export interface EngineSetup {
  readonly registry: EngineRegistry;
  /** The status of the engine the user cares about (ComfyUI); the stub has no process. */
  readonly status: () => EngineStatus;
  /** The hot swap of ComfyUI; test setups with their own fake engines have none. */
  readonly comfy?: ComfySlot;
  /** Reads the prices of the remote models (`remotePrices`); a setup with none reads no price, so no remote model has one. */
  readonly prices?: PriceReader;
  /** The adapters of the models a provider's own catalog lists, read at each call (the same array until the catalog changes); a setup with none lists none. */
  readonly remoteAdapters?: () => readonly ModelAdapter[];
  /** Asks a named service whether it accepts a key before the settings store it (`remoteParts`' `checkKey`); a setup with none stores every key as typed. */
  readonly keyCheck?: ServiceKeyCheck;
}

/** What an engine setup gets from the composition root. */
export interface EngineSetupContext {
  readonly dataDir: string;
  /** Config `ports.engine`: the first port the ComfyUI supervisor tries. */
  readonly firstPort: number;
  /** Every ComfyUI state change; the root publishes it as `engine.status`. */
  readonly onState: (status: EngineStatus) => void;
  readonly log: Logger;
  /** The studio config as started: the engine home (`paths.engine`) is read from `liveConfig`, from this when that is absent. */
  readonly config: StudioConfig;
  /**
   * The config now in force, read at every ComfyUI start for its `extra_model_paths.yaml` and at every reload of the slot for the
   * engine home, so a model folder added or an engine folder moved by `settings.set` reaches the next start; `config` when absent.
   */
  readonly liveConfig?: () => StudioConfig;
  /** Where ComfyUI is installed: `engineHomeOf(liveConfig(), layout)`. */
  readonly layout: RuntimeLayout;
  /**
   * The anonymous session: its routing of log lines, and the job holding the lane, so the driver's lines about a
   * session job and the process's output while one runs go to the session's own logs. Absent: everything goes to the studio's.
   */
  readonly session?: { readonly logs: SessionLogs; readonly running: () => JobId | null };
  /** Which preview decoder the model of a job needs, as far as it is known (`previewDecoderOf`); absent or `undefined`: unknown, the job runs as under «Авто». */
  readonly previewDecoderOf?: (job: JobId) => PreviewDecoderInfo | undefined;
  /**
   * The studio's memory ceilings and the PC's totals, read at every ComfyUI start: the VRAM the ceiling leaves out is reserved and the
   * RAM cache kept within the RAM ceiling (`memoryCapArgs`). Absent: no ceilings.
   */
  readonly memory?: () => { readonly caps: MemoryAmounts; readonly totals: MemoryAmounts };
  /**
   * Where fal's queue API is and how it is reached: the real address and `fetch` unless a test or the test world brings its own
   * (the fake fal server). Never a setting: the user does not see an address.
   */
  readonly fal?: RemoteServerOptions | undefined;
  /** Where OpenRouter's API is and how it is reached, as `fal` says of fal's (the fake OpenRouter server). */
  readonly openrouter?: RemoteServerOptions | undefined;
  /** Where the services on the OpenAI images wire are and how they are reached: one fake server answers for all of them. */
  readonly openaiImages?: RemoteServerOptions | undefined;
  /** Where Black Forest Labs' API is and how it is reached, as `fal` says of fal's (the fake BFL server). */
  readonly bfl?: RemoteServerOptions | undefined;
  /** Where Google Gemini's API is and how it is reached, as `fal` says of fal's (the fake Gemini server). */
  readonly gemini?: RemoteServerOptions | undefined;
  /** Where Ideogram's API is and how it is reached, as `fal` says of fal's (the fake Ideogram server). */
  readonly ideogram?: RemoteServerOptions | undefined;
  /** Where Runware's API is and how it is reached, as `fal` says of fal's (the fake Runware server). */
  readonly runware?: RemoteServerOptions | undefined;
  /** Where Replicate's API is and how it is reached, as `fal` says of fal's (the fake Replicate server). */
  readonly replicate?: RemoteServerOptions | undefined;
  /** Where Higgsfield's API is and how it is reached, as `fal` says of fal's (the fake Higgsfield server). */
  readonly higgsfield?: RemoteServerOptions | undefined;
}

/** The address and the `fetch` of a provider's client, for a test (`StudioAppOptions.fal`, `StudioAppOptions.openrouter`). */
export interface RemoteServerOptions {
  readonly baseUrl?: string | undefined;
  readonly fetch?: typeof fetch | undefined;
}

/** The address and the `fetch` of fal's client, for a test (`StudioAppOptions.fal`). */
export type FalOptions = RemoteServerOptions;

/** The RAM and VRAM of one reading, in MB: a ceiling, or the PC's total (`null`: no ceiling, or not known). */
interface MemoryAmounts {
  readonly ramMb: number | null;
  readonly vramMb: number | null;
}

/** Builds the engines; tests pass their own instead of the real ones. */
export type EngineSetupFactory = (context: EngineSetupContext) => Promise<EngineSetup>;

/**
 * Stands in for ComfyUI when it is not installed: the studio still starts, and the first job
 * that needs the engine fails with the install hint instead of a crash at launch.
 */
const makeUnavailableEngine = (kind: string, reason: AppError): Engine => {
  const refuse = (): Promise<never> =>
    Promise.reject(new AppError(reason.code, reason.message, { cause: reason }));
  return {
    kind,
    ensureRunning: refuse,
    run: refuse,
    postProcess: refuse,
    free: () => Promise.resolve(),
    stop: () => Promise.resolve(),
    state: () => ({ kind, state: 'stopped', model: null, message: reason.message }),
  };
};

/** Why an engine entry is out of use. */
type SuspendedWhy = NonNullable<EngineEntry['suspendedReason']>;

/** What stands in the registry for ComfyUI: its entry and how to read its status. */
interface ComfyState {
  readonly entry: EngineEntry;
  readonly status: () => EngineStatus;
  readonly flags: EngineFlagFacts;
}

/** The extra start flags of one install: the names its parser lists and the flags its last spawn was given (none before a first start). */
interface FlagState {
  readonly known: EngineFlagNames | undefined;
  started: readonly string[] | null;
  /** The memory ceilings' flags the last spawn was given (`memoryArgsOf`); none before a first start. */
  startedMemory?: readonly string[] | null;
}

/** The engine states in which the process runs: `started` of a stopped one is no fact. */
const RUNNING_STATES: ReadonlySet<EngineStatus['state']> = new Set([
  'starting',
  'loading',
  'ready',
]);

/** What the settings and the sidecar read of a {@link FlagState}: the flags the engine runs with, `null` while it does not run. */
const factsOf = (
  flags: FlagState,
  status: () => EngineStatus,
  memoryNow: () => readonly string[] = () => [],
): EngineFlagFacts => ({
  known: () => flags.known,
  started: () => (RUNNING_STATES.has(status().state) ? flags.started : null),
  memoryPending: () =>
    RUNNING_STATES.has(status().state) &&
    (flags.startedMemory ?? []).join('\0') !== memoryNow().join('\0'),
});

/**
 * The memory ceilings' start flags now (`memoryCapArgs` from the ceilings and the PC's totals), less one whose exclusive group a
 * kept flag of the user's takes (his `--cache-none` is his chosen cache: the parser would stop on both).
 */
const memoryArgsOf = (
  context: EngineSetupContext,
  kept: readonly string[],
  known: EngineFlagNames | undefined,
): readonly string[] => {
  const memory = context.memory?.();
  return memory === undefined
    ? []
    : flagsBeside(memoryCapArgs(memory.caps, memory.totals), kept, known);
};

/** The memory flags a start now passes, with the user's flags as that start reads them. */
const memoryNowOf = (context: EngineSetupContext, flags: FlagState) => (): readonly string[] =>
  memoryArgsOf(context, engineFlagsToStart(liveConfigOf(context)(), flags.known).kept, flags.known);

/**
 * The stand-in as a registry entry, with a `stopped` status that says why. It is always out of use (`suspended`), so a
 * generating door refuses at once with its `why`: `engine-missing` when the engine is not installed, `engine-installing` while an
 * install or sync has it.
 */
const unavailableState = (reason: AppError, why: SuspendedWhy): ComfyState => {
  const status: EngineStatus = {
    kind: 'comfy',
    state: 'stopped',
    model: null,
    message: reason.message,
  };
  return {
    entry: {
      engine: makeUnavailableEngine('comfy', reason),
      version: 'not installed',
      lock: 'lock.none',
      usesGpu: true,
      suspended: reason.message,
      suspendedReason: why,
    },
    status: () => status,
    flags: { known: () => undefined, started: () => null },
  };
};

type EngineInstall = Awaited<ReturnType<typeof readEngineInstall>>;

/** The config now in force, read when a start or a job needs it: the live one, else the config the studio started with. */
const liveConfigOf = (context: EngineSetupContext): (() => StudioConfig) =>
  context.liveConfig ?? (() => context.config);

/** The ComfyUI flag for an engine whose torch saw no device at install: it runs on the processor. */
const COMFY_CPU_ARGS: readonly string[] = ['--cpu'];

/**
 * Runs before every ComfyUI start: the install's tracked files are looked for again (an engine deleted by hand since the studio
 * started is not started: the job fails with `ENGINE_UNAVAILABLE`); the shipped engine files are copied into the home when it runs
 * the lock they ship with, by an installed app or the repo's main tree, never by a worktree's backend (the home's old launcher
 * cannot answer a studio that sends the engine secret; a no-op where the
 * resources are the home), then `extra_model_paths.yaml` is written and
 * the inputs earlier jobs staged in the engine's `input` folder and the pictures a failed save left in its `output` folder
 * are swept (a job stages after the engine is running, and saves before the lane moves on).
 */
const beforeEngineStart = (context: EngineSetupContext, install: EngineInstall) => {
  const writeModelPaths = makeWriteEngineModelPaths(
    install.modelPaths,
    join(install.home, 'custom_nodes'),
    liveConfigOf(context),
  );
  return async (): Promise<void> => {
    await readEngineInstall(install.home);
    if (context.layout.ownsEngineHome) {
      await syncResourcesAtStart(
        context.layout.engineResources,
        install.home,
        install.lockSha256,
        install.torch.build,
      );
    }
    await writeModelPaths();
    await sweepEngineInputs(join(context.dataDir, 'engine'));
    await sweepEngineOutputs(join(context.dataDir, 'engine'));
    // what a crash left in the folders only the engine and its install write in: ComfyUI keeps its own temp (previews) when its
    // assets system is on, and an install's unpack folders go at its end
    await emptyFolder(join(context.dataDir, 'engine', 'tmp', 'temp'));
    await emptyFolder(join(install.home, 'cache', 'tmp'));
  };
};

/** The flags the studio itself starts this install with. */
const studioArgsOf = (install: EngineInstall): readonly string[] => [
  ...COMFY_PREVIEW_ARGS,
  ...COMFY_CLASSIC_LOADING_ARGS,
  // torch saw no device when the engine was installed: the engine runs on the processor
  ...(install.torch.device === null ? COMFY_CPU_ARGS : []),
];

/**
 * What the ComfyUI supervisor is built from: the install, the studio's data dir and first port, the
 * `engine.status` callback, the model-paths file written before each start, and `COMFY_PREVIEW_ARGS`
 * (a live preview of every sampler step) with `COMFY_CLASSIC_LOADING_ARGS` (no
 * DynamicVRAM, so a load puts real weights where the studio says) as the extra flags, then the user's own (`engine.flags`, read at every
 * spawn: the words the engine's parser would not stop on, the others left out with a log line). `flags` is told what each spawn was given.
 */
export const comfySupervisorOptions = (
  context: EngineSetupContext,
  install: EngineInstall,
  flags: FlagState = { known: undefined, started: null },
): Parameters<typeof makeComfySupervisor>[0] => ({
  install,
  dataDir: context.dataDir,
  firstPort: context.firstPort,
  onState: context.onState,
  extraArgs: () => {
    const { kept, dropped } = engineFlagsToStart(liveConfigOf(context)(), flags.known);
    flags.started = kept;
    if (dropped.length > 0) {
      context.log
        .child({ module: 'engine' })
        .warn({ dropped }, 'engine flags the installed engine would stop on were left out');
    }
    const caps = memoryArgsOf(context, kept, flags.known);
    flags.startedMemory = caps;
    return [...studioArgsOf(install), ...caps, ...kept];
  },
  startFlags: () => flags.started ?? [],
  allowSystemDrive: context.config.guardedDrive === undefined,
  ...(context.session === undefined
    ? {}
    : {
        outputRoute: () => context.session?.logs.engineOutput(context.session.running()),
      }),
  beforeStart: beforeEngineStart(context, install),
});

/** The driver's debug lines (raw payloads, by job id): a session job's go to the session's own log. */
const driverLog = (
  context: EngineSetupContext,
): { debug(fields: Record<string, unknown>, message: string): void } => {
  const log = context.log.child({ module: 'engine' });
  return {
    debug: (fields: Record<string, unknown>, message: string) => {
      const owner = typeof fields.jobId === 'string' ? fields.jobId : undefined;
      (context.session?.logs.of(log, owner) ?? log).debug(fields, message);
    },
  };
};

/**
 * What the ComfyUI engine driver is built from: the supervisor, the engine folder, the driver's debug log and the preview method
 * of the «Чіткі превʼю» switch, asked for every generation from the config now in force.
 */
export const comfyEngineOptions = (
  context: EngineSetupContext,
  supervisor: EngineSupervisor,
): Parameters<typeof makeComfyEngine>[0] => ({
  supervisor,
  engineDir: join(context.dataDir, 'engine'),
  previewMethod: (job) =>
    previewMethodOf(liveConfigOf(context)(), context.previewDecoderOf?.(job.jobId)),
  log: driverLog(context),
});

/**
 * ComfyUI over the supervisor — nothing starts here: the supervisor spawns the process on
 * the first job that needs it (the studio never touches the GPU at launch) — or, without an
 * install, the unavailable stand-in.
 */
const comfyEntry = async (context: EngineSetupContext): Promise<ComfyState> => {
  try {
    const install = await readEngineInstall(engineHomeOf(liveConfigOf(context)(), context.layout));
    const flags: FlagState = {
      known: await readEngineFlagNames(install.comfyDir, studioArgsOf(install)),
      started: null,
    };
    const supervisor = makeComfySupervisor(comfySupervisorOptions(context, install, flags));
    // the engine's own node list says which loaders hold a part and which run as the engine's own; only that table is kept
    const loaders = loaderTableOf((await engineNodeList(install.home)).info);
    const engine = makeComfyEngine({ ...comfyEngineOptions(context, supervisor), loaders });
    return {
      entry: {
        engine,
        version: `ComfyUI ${install.comfyuiTag}`,
        // a literal per torch build, not the lock file's hash: an engine update that moves the lock keeps every frame's key
        lock: TORCH_BUILDS[install.torch.build].keyLock,
        usesGpu: true,
        // the sidecar names the flags the engine runs with, when it has any
        flags: () => factsOf(flags, () => supervisor.status()).started() ?? [],
      },
      status: () => supervisor.status(),
      flags: factsOf(flags, () => supervisor.status(), memoryNowOf(context, flags)),
    };
  } catch (error) {
    if (!(error instanceof AppError) || error.code !== 'ENGINE_UNAVAILABLE') {
      throw error;
    }
    context.log
      .child({ module: 'engine' })
      .warn({ reason: error.message }, 'ComfyUI is unavailable');
    return unavailableState(error, DOOR_REFUSAL.engineMissing);
  }
};

/**
 * The studio's engines: ComfyUI and, outside an installed app, the no-GPU stub (like its adapter,
 * the stub is for tests and a dev build). Both are only constructed here; the first job that needs one starts it.
 */
export const defaultEngineSetup: EngineSetupFactory = async (context) => {
  let comfy = await comfyEntry(context);
  const stub: EngineEntry = {
    engine: makeStubEngine({ engineDir: join(context.dataDir, 'engine') }),
    version: 'stub 1',
    lock: 'stub.1',
    usesGpu: false,
  };
  const withStub = context.layout.mode !== 'packaged';
  const remote = await remoteParts(context);
  // Every lookup reads the current ComfyUI entry, so a swap reaches the scheduler and the jobs.
  const registry: EngineRegistry = registryOver(
    () => (withStub ? [comfy.entry, stub] : [comfy.entry]),
    remote,
  );
  const swap = (next: ComfyState): void => {
    comfy = next;
    context.onState(next.status());
  };
  return {
    registry,
    status: () => comfy.status(),
    prices: remote.prices,
    remoteAdapters: remote.adapters,
    keyCheck: remote.checkKey,
    comfy: {
      suspend: async (reason) => {
        await comfy.entry.engine.stop();
        swap(
          unavailableState(
            new AppError('ENGINE_UNAVAILABLE', reason),
            DOOR_REFUSAL.engineInstalling,
          ),
        );
      },
      reload: async () => {
        swap(await comfyEntry(context));
      },
      flags: () => comfy.flags,
    },
  };
};
