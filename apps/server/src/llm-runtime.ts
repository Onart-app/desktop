import { access, mkdir } from 'node:fs/promises';
import { join, win32 } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { AppError, LLM_PORT_RANGE, placeIn } from '@onart/contracts';
import { makeLlmCatalog, makeLlmRuntime } from '@onart/core';
import {
  eraseLlamaSlots,
  LLAMA_EXE,
  LLAMA_FOLDER,
  makeFolderOpener,
  makeLlamaLauncher,
  makeLlamaProbe,
  makeLlmFiles,
  makeLlmHashFile,
  makeLlmLoadFile,
  makeLlmRecordFile,
  makeLogTail,
  makeOpenAiClient,
  makeOsMemoryProbe,
  makePortProbe,
  makeSqliteLlmOrigins,
  makeWindowsProcessInfo,
  ownedFolder,
  randomIds,
  systemClock,
  systemTimers,
} from '@onart/infra';

import { enginesRootOf } from './engine-home.ts';
import { makeLlamaSide } from './llama-side.ts';
import { catalogRoots, firstWritable } from './model-roots.ts';
import { memorySettingsOf } from './settings-memory.ts';

import type { LlmConfig, StudioConfig } from './config.ts';
import type { LlamaLink, LlamaSideOverrides } from './llama-side.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { LlmFlagHooks, LlmHooksRef } from './settings-llm.ts';
import type { SessionLogs } from './session-logs.ts';
import type {
  LlamaEngine,
  LlmInstalledList,
  LlmOpenFolderInput,
  LlmServerStatus,
  Opened,
} from '@onart/contracts';
import type {
  EventBus,
  FolderOpener,
  GpuProbe,
  LlmCatalog,
  LlmFiles,
  LlmLauncher,
  LlmLogReader,
  LlmOriginStore,
  LlmProbe,
  LlmRuntime,
  LlmRuntimeConfig,
  ManageLlamaEngine,
  ModelRoot,
  PortProbe,
  ProcessInfo,
  Scheduler,
  Timers,
} from '@onart/core';
import type { EngineFlagNames, LlamaPin, LlamaProbe, StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/** The ports the studio's llama-server may take, first free one first. Never 9223–9232. */
const LLM_PORTS: readonly number[] = Array.from(
  { length: LLM_PORT_RANGE.to - LLM_PORT_RANGE.from + 1 },
  (_, index) => LLM_PORT_RANGE.from + index,
);

/**
 * What a test replaces in the LLM runtime, and the one thing production adds: the launcher. `createApp` has **none**
 * by default, so a test or agent studio can never start a llama-server; only `main.ts` without `--port` wires the real
 * one ({@link productionLlm}). Everything else defaults to the real machine: the process table, the log reader, the model
 * files and the engine folder.
 */
export interface LlmOverrides {
  /** Starts llama-server. Absent: every start fails (reason `other`) and nothing is spawned. */
  launcher?: LlmLauncher | undefined;
  /** Asks a llama-server on a port whether it is ready; the real `/health` probe by default. */
  probe?: LlmProbe | undefined;
  /** The machine's process table (describe, port owner, verified kill); Windows PowerShell by default. */
  info?: ProcessInfo | undefined;
  /** Whether something listens on a port of the range; default a TCP look at `127.0.0.1`. */
  portProbe?: PortProbe | undefined;
  /** Reads `llm.log` for the failure words. */
  logs?: LlmLogReader | undefined;
  /** The model files on disk. */
  files?: LlmFiles | undefined;
  /** Opens a folder in Explorer. */
  opener?: FolderOpener | undefined;
  /** The model roots (the config's by default); the first that is not read-only gets downloads. */
  roots?: readonly ModelRoot[] | undefined;
  /** `llama-server.exe`; `<engines>\llama\llama-server.exe` by default. A missing file is the state `no-engine`. */
  exe?: string | undefined;
  /** Reads the llama.cpp build of the exe (`--version`, once per file); by default only where a launcher is wired, so no test runs the exe. */
  build?: (() => Promise<number | undefined>) | undefined;
  /**
   * The engines folder the update builds in and switches (`llama` and `llama-b<build>` inside it); the engines' root in force by default (`enginesRootOf`). A studio with no
   * launcher and no folder of its own never updates the engine: the root's folder is the user's.
   */
  enginesDir?: string | undefined;
  /** The names llama-server takes (its `--help`), read once per file; by default only where a launcher is wired, so no test runs the exe. */
  flags?: (() => Promise<EngineFlagNames | undefined>) | undefined;
  /** The llama.cpp build the app ships; the pins file in the resources by default. */
  pin?: (() => Promise<LlamaPin | undefined>) | undefined;
  /** Asks the unpacked server for its build and options before it is switched in; its `--version` and `--help` by default. */
  probeBuilt?: LlamaProbe | undefined;
  /** The ports it may take; {@link LLM_PORTS}. */
  ports?: readonly number[] | undefined;
  /** Settings changes this close together are one load; 500 ms. */
  debounceMs?: number | undefined;
  /** Timers of the debounce; real ones by default. */
  timers?: Timers | undefined;
  /** The supervisor's waits (the 5 s for a killed process to go, the 250 ms health poll); real ones by default. */
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

/**
 * The LLM side of the production studio: the real launcher (hidden `llama-server.exe`, output appended to
 * `data/logs/llm.log`). A process started with `--port` is a test, an agent's or a world's studio and gets none, so it can
 * never start a server beside the user's; the one exception is a config that opts in with `llm.launch.port` (the GPU smoke's
 * instance): its launcher takes that one port and none of the studio's range.
 */
export const productionLlm = (config: {
  readonly portPinned: boolean;
  readonly llm: Pick<LlmConfig, 'launch'>;
}): LlmOverrides | undefined => {
  if (!config.portPinned) {
    return { launcher: makeLlamaLauncher({ info: makeWindowsProcessInfo() }) };
  }
  const port = config.llm.launch?.port;
  return port === undefined
    ? undefined
    : { launcher: makeLlamaLauncher({ info: makeWindowsProcessInfo() }), ports: [port] };
};

/** The launcher of a studio that has none wired: every start fails, nothing is spawned. */
const noLauncher: LlmLauncher = {
  start: () =>
    Promise.reject(new Error('This studio does not start llama-server (no launcher is wired)')),
};

/** The server's side of `llm.*`: what the handlers of `installed`, `server` and `openFolder` (`restart` is the memory's) call. */
export interface LlmServerRoutes {
  /** The models on this PC with their parameters, memory need and fit. */
  installed: () => Promise<LlmInstalledList>;
  /** Looks again at the model file and the engine, then answers where the server stands. */
  server: () => Promise<LlmServerStatus>;
  /** Opens the folder of the model `id`, or the folder downloads go to, in Explorer. */
  openFolder: (input: LlmOpenFolderInput) => Promise<Opened>;
}

/** The LLM runtime wired over the studio: what the settings, the hub, the prompts and the router use. */
export interface WiredLlm {
  runtime: LlmRuntime;
  /**
   * At studio start: ends a llama-server a crashed studio (or the retired `llm-start.cmd`) left, by the facts its record
   * names, and starts nothing. Status events begin after it, so a start adds no `llm.server` event of its own.
   */
  boot: () => Promise<void>;
  catalog: LlmCatalog;
  /** Where each downloaded file came from (SQLite `llm_origins`). */
  origins: LlmOriginStore;
  /** The llama.cpp build the llama-server is, read once per exe file; undefined when it is not read (no exe, no launcher, a print that names none). */
  engineBuild: () => Promise<number | undefined>;
  /** Where llama-server stands for the engine block of the settings: its file there or not, whether the app ships a newer build, the run going or its failure. */
  engine: () => Promise<LlamaEngine>;
  /** llama.cpp's download and update (`environment.install | sync | cancel` with `engine: 'llama'`). */
  update: ManageLlamaEngine;
  /**
   * Late-bound by the environment (`buildEnvironment`): `announce` puts llama.cpp's news on the `environment.status` stream, and
   * `exclusive` says why the update must wait for ComfyUI's install (undefined when none runs).
   */
  link: LlamaLink;
  /** The helper's start flags: the names the installed llama-server takes, what the running one was started with, the act of a change. */
  flags: LlmFlagHooks;
  /** The model roots now in force (the hub downloads into the first writable one). */
  roots: () => readonly ModelRoot[];
  routes: LlmServerRoutes;
  /**
   * Late-bound by the memory (`buildMemory`): makes the VRAM a start of the server needs by stepping our `auto` engine parts to
   * RAM. The runtime's room check calls it before it reads the card, so a start by a call and the lane's load make room alike.
   */
  room: {
    current: ((needMb: number) => Promise<void>) | undefined;
    /** Late-bound too: whether a start needing `needMb` of VRAM stays within the studio's VRAM ceiling (absent: no ceiling known). */
    withinCap: ((needMb: number) => Promise<boolean>) | undefined;
  };
  /** The roots' `llm` folder downloads go to, created when absent; undefined without a writable root. */
  downloadFolder: () => string | undefined;
  /**
   * Makes the helper's server forget what its slot holds, so no prompt of the anonymous session stays in its memory after the
   * session ends; the server is not restarted. The studio's own (started with `--slot-save-path`) when it is up, else an
   * external server as a best effort. Never throws and never waits past the erase's timeout; an erase not taken is a warning.
   */
  eraseSlots: () => Promise<void>;
}

/** What {@link buildLlmRuntime} is built from. */
export interface LlmRuntimeContext {
  /** The config now in force, read at each use. */
  config: () => StudioConfig;
  layout: RuntimeLayout;
  dataDir: string;
  database: StudioDatabase;
  scheduler: Scheduler;
  bus: EventBus;
  gpu: GpuProbe;
  log: Logger;
  /** The model roots a test shares with the hub (`hub.roots`); `overrides.roots` wins, the config's roots otherwise. */
  roots?: readonly ModelRoot[] | undefined;
  /** Drops what llama-server writes while a call of the anonymous session runs. */
  sessionLogs: Pick<SessionLogs, 'llmCall'>;
  overrides?: LlmOverrides | undefined;
}

/** What the runtime reads from the live config on every use (the settings store keeps it current). */
const runtimeConfigOf = ({ llm }: StudioConfig): LlmRuntimeConfig => ({
  source: llm.source,
  active: llm.local.active,
  models: llm.local.models,
  external: {
    baseUrl: llm.baseUrl,
    model: llm.model,
    apiKey: llm.apiKey,
    temperature: llm.temperature,
    sampling: llm.sampling,
    timeoutMs: llm.timeoutMs,
  },
});

const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

/** `llm.openFolder`: the model's folder, else the folder downloads go to (made when absent: it is ours). */
const makeOpenFolder =
  (
    catalog: LlmCatalog,
    opener: FolderOpener,
    downloadFolder: () => string | undefined,
  ): LlmServerRoutes['openFolder'] =>
  async ({ id }) => {
    if (id !== undefined) {
      const found = await catalog.resolve(id);
      if (found === undefined) {
        throw new AppError('NOT_FOUND', `No installed model ${id}`, { details: { id } });
      }
      await opener.open(win32.dirname(found.modelPath));
      return { opened: true };
    }
    const folder = downloadFolder();
    if (folder === undefined) {
      throw new AppError('NOT_FOUND', 'No model folder the studio may write to is configured');
    }
    await ownedFolder(win32.dirname(folder)); // the folder above it is the models folder: marked when made now
    await mkdir(folder, { recursive: true });
    await opener.open(folder);
    return { opened: true };
  };

/**
 * The installed-model catalog over the model roots' `llm` folders; a finished hash tells the hub something may now match, and the
 * runtime (`runtime`, bound late: the catalog is built first) looks again, since a model that landed or went changes its status.
 */
const buildCatalog = (
  context: LlmRuntimeContext,
  roots: () => readonly ModelRoot[],
  origins: LlmOriginStore,
  runtime: () => Pick<LlmRuntime, 'refresh'>,
): LlmCatalog => {
  const { config, dataDir, bus, gpu, log, overrides = {} } = context;
  return makeLlmCatalog({
    files: overrides.files ?? makeLlmFiles(),
    hashes: makeLlmHashFile(join(dataDir, 'cache', 'llm.json')),
    origins,
    gpu,
    memory: makeOsMemoryProbe(),
    roots,
    overrides: () => config().llm.local.models,
    onChange: () => {
      bus.publish({ type: 'llm.hub', data: { what: 'installed' } });
      runtime()
        .refresh()
        .catch((error: unknown) => {
          log.child({ module: 'llm' }).warn({ err: error }, 'cannot look at the helper again');
        });
    },
    onError: (error, path) => {
      log.child({ module: 'llm' }).warn({ err: error, path }, 'cannot read or hash a model file');
    },
  });
};

/** How long the look at an external server's address may take: it is on the lane's critical path, before room is made. */
const REACH_LOOK_MS = 1500;

/**
 * Whether the external LLM server is there at all: `GET /models` under a short bound. Any HTTP answer, a refusal or
 * a 404 too, counts as there; only `unreachable` (no connection at all) says it is not. A look that merely ran out of its
 * 1.5 s (`timeout`: a server on this PC that is waking up, loading its model) counts as there too: the call itself runs under
 * its own, longer timeout, so that server keeps the queue's default room.
 */
export const externalAnswers = async (external: LlmRuntimeConfig['external']): Promise<boolean> => {
  const settings = { ...external, timeoutMs: Math.min(external.timeoutMs, REACH_LOOK_MS) };
  try {
    await makeOpenAiClient({ settings: () => Promise.resolve(settings) }).models();
    return true;
  } catch (error) {
    const kind = error instanceof AppError ? error.details?.kind : undefined;
    return kind !== 'unreachable';
  }
};

/** The engines' root in force now (`paths.engine` is live): the test's override, else {@link enginesRootOf}. */
const enginesDirOf = ({ overrides = {}, layout, config }: LlmRuntimeContext): string =>
  overrides.enginesDir ?? enginesRootOf(config(), layout);

/** `llama-server.exe` of the studio now: the override, else `<engines' root>\llama`, read at each use so a changed root is followed. */
const llamaExeOf = (context: LlmRuntimeContext): string =>
  context.overrides?.exe ?? join(enginesDirOf(context), LLAMA_FOLDER, LLAMA_EXE);

/** What llama-server's side reads of the overrides: the real machine is where a launcher is wired. */
const sideOverridesOf = (overrides: LlmOverrides | undefined): LlamaSideOverrides => ({
  enginesDir: overrides?.enginesDir,
  flags: overrides?.flags,
  pin: overrides?.pin,
  probeBuilt: overrides?.probeBuilt,
  build: overrides?.build,
  real: overrides?.launcher !== undefined,
});

/** The runtime over the machine: the launcher (or none), the probe, the record, the log, the process table, the lane. */
const buildRuntime = (
  context: LlmRuntimeContext,
  catalog: LlmCatalog,
  parts: {
    onStatus: (status: LlmServerStatus) => void;
    room: WiredLlm['room'];
    extraArgs: () => Promise<readonly string[]>;
  },
): LlmRuntime => {
  const { onStatus, room, extraArgs } = parts;
  const { config, scheduler, log, dataDir, overrides = {} } = context;
  return makeLlmRuntime({
    catalog,
    config: () => runtimeConfigOf(config()),
    lease: (task, options) => scheduler.withGpu(task, options),
    relabel: (id, label) => scheduler.relabelLease(id, label),
    ids: randomIds,
    timers: overrides.timers ?? systemTimers,
    clock: systemClock,
    sleep: overrides.sleep ?? ((ms) => delay(ms)),
    launcher: overrides.launcher ?? noLauncher,
    probe: overrides.probe ?? makeLlamaProbe(),
    records: makeLlmRecordFile(join(dataDir, 'run', 'llm.json')),
    logs: overrides.logs ?? makeLogTail(),
    info: overrides.info ?? makeWindowsProcessInfo(),
    portProbe: overrides.portProbe ?? makePortProbe(),
    exe: () => llamaExeOf(context),
    exeExists: () => exists(llamaExeOf(context)),
    logFile: join(dataDir, 'logs', 'llm.log'),
    // an empty folder of ours: with it llama-server takes the slot's erase at the session's end (it saves nothing there)
    slotDir: join(dataDir, 'run', 'llm-slots'),
    extraArgs,
    ports: overrides.ports ?? LLM_PORTS,
    ...(overrides.debounceMs === undefined ? {} : { debounceMs: overrides.debounceMs }),
    externalReachable: () => externalAnswers(runtimeConfigOf(config()).external),
    // «Мовні моделі: Автоматично»: a call that finds the server absent starts it, read live
    autoLoad: () => memorySettingsOf(config()).autoLoad.llm,
    place: () => placeIn(memorySettingsOf(config()), 'llm'),
    // The room a GPU load asks: the card's free VRAM now, within the studio's VRAM ceiling (`checkRoom`); no reading means no room.
    checkRoom: async (needMb) => {
      await room.current?.(needMb).catch(() => undefined); // best effort: the reading below says what fits
      const gpu = await context.gpu.read().catch(() => null);
      const withinCap = (await room.withinCap?.(needMb).catch(() => true)) ?? true;
      return { fits: gpu !== null && gpu.freeMb >= needMb && withinCap, freeMb: gpu?.freeMb };
    },
    loads: makeLlmLoadFile(join(dataDir, 'cache', 'llm-loads.json')),
    onStatus,
    onError: (error) => {
      log.child({ module: 'llm' }).error({ err: error }, 'the LLM runtime hit an unexpected error');
    },
  });
};

/**
 * {@link WiredLlm.eraseSlots}: the studio's own server when it is up, else the external one's origin (a best effort: it may be no
 * llama-server, or one started without `--slot-save-path`). No server, nothing to erase.
 */
const eraseSlotsOf = async (
  runtime: Pick<LlmRuntime, 'status'>,
  context: Pick<LlmRuntimeContext, 'config' | 'log'>,
): Promise<void> => {
  const { llm } = context.config();
  const { state, port } = runtime.status();
  const own = llm.source === 'studio';
  const origin = own
    ? state === 'ready' && port !== undefined
      ? `http://127.0.0.1:${String(port)}`
      : undefined
    : URL.parse(llm.baseUrl)?.origin;
  if (origin === undefined || origin === 'null') {
    return;
  }
  const erased = await eraseLlamaSlots(origin, own ? {} : { apiKey: llm.apiKey });
  if (!erased) {
    context.log
      .child({ module: 'llm' })
      .warn(
        { origin, own },
        'the helper server did not erase its slot: the anonymous session’s last prompt may stay in its memory until it restarts',
      );
  }
};

/**
 * The runtime with the session's calls guarded: the lines llama-server writes to `logs/llm.log` while a call of the
 * anonymous session runs are dropped (`SessionLogs.llmCall`), inside the call's lease, so no other call writes meanwhile.
 */
const withoutSessionLines = (runtime: LlmRuntime, context: LlmRuntimeContext): LlmRuntime => ({
  ...runtime,
  leasedCall: (options, work) =>
    runtime.leasedCall(options, (signal) =>
      context.sessionLogs.llmCall(
        options.lease.projectId,
        join(context.dataDir, 'logs', 'llm.log'),
        () => work(signal),
      ),
    ),
});

/**
 * The studio's llama-server runtime: the installed-model catalog over the model roots' `llm` folders and the
 * supervisor that starts, probes and ends the process, tied to the scheduler's GPU lane. Nothing starts here: the server
 * starts lazily inside a lease (the first call that finds it stopped, or a user's change), and boot only reaps a process
 * a crashed studio left. `main.ts` is the only place that hands it a real launcher ({@link productionLlm}).
 */
const buildLlmRuntime = (context: LlmRuntimeContext): WiredLlm => {
  const { database, bus, overrides = {} } = context;
  const roots = (): readonly ModelRoot[] =>
    overrides.roots ?? context.roots ?? catalogRoots(context.config());
  const origins = makeSqliteLlmOrigins(database.db);
  const catalog = buildCatalog(context, roots, origins, () => runtime);
  // The runtime publishes its first status while it boots; that is no news to anyone (the SPA asks `llm.server`).
  let live = false;
  const room: WiredLlm['room'] = { current: undefined, withinCap: undefined };
  const llama = makeLlamaSide({
    ...context,
    enginesDir: () => enginesDirOf(context),
    exe: () => llamaExeOf(context),
    overrides: sideOverridesOf(overrides),
    runtime: () => runtime,
  });
  const runtime: LlmRuntime = withoutSessionLines(
    buildRuntime(context, catalog, {
      onStatus: (status) => {
        if (live) {
          bus.publish({ type: 'llm.server', data: status });
        }
      },
      room,
      extraArgs: llama.extraArgs,
    }),
    context,
  );
  const downloadFolder = (): string | undefined => {
    const root = firstWritable(roots());
    return root === undefined ? undefined : win32.join(root.path, 'llm');
  };
  return {
    runtime,
    boot: async () => {
      try {
        await runtime.boot();
      } finally {
        live = true;
      }
    },
    catalog,
    origins,
    roots,
    engineBuild: llama.engineBuild,
    engine: () => llama.update.status(),
    update: llama.update,
    link: llama.link,
    flags: llama.flags,
    room,
    downloadFolder,
    eraseSlots: () => eraseSlotsOf(runtime, context),
    routes: {
      installed: () => runtime.installed(),
      server: () => runtime.refresh(),
      openFolder: makeOpenFolder(catalog, overrides.opener ?? makeFolderOpener(), downloadFolder),
    },
  };
};

/**
 * {@link buildLlmRuntime}, then binds the settings' hooks to it (the installed models, and the news that the source or the
 * models changed) and boots it: a llama-server a crashed studio (or the retired `llm-start.cmd`) left is ended by the facts
 * its record names. Nothing is started: launching the studio touches no GPU. A boot that fails is logged, not fatal.
 */
export const startLlmRuntime = async (
  context: LlmRuntimeContext,
  hooks: LlmHooksRef,
): Promise<WiredLlm> => {
  const llm = buildLlmRuntime(context);
  hooks.current = {
    installed: async () => (await llm.runtime.installed()).models,
    changed: (author) => {
      llm.runtime.applySettings(author);
    },
    flags: llm.flags,
  };
  void llm.flags.ensure(); // warms the names of the installed llama-server's options (a print that loads no model), for the settings' first read
  await llm.boot().catch((error: unknown) => {
    context.log
      .child({ module: 'llm' })
      .error({ err: error }, 'cannot check for a stale llama-server');
  });
  return llm;
};
