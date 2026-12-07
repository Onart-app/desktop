import { isAbsolute, relative, resolve } from 'node:path';

import {
  ANONYMOUS_FOLDER,
  anonymousWorkspaceIds,
  makeExportFrame,
  makeGetAsset,
  makeGetPreview,
  makeReadDisks,
  makeRecordAgentCall,
} from '@onart/core';
import {
  makeDiskProbe,
  makeFileRevealer,
  makeFolderOpener,
  makeOsMemoryProbe,
  makeSharpResizer,
  makeSqliteEventBus,
  randomIds,
  systemClock,
} from '@onart/infra';

import { makeAnonymousScope } from './anonymous-scope.ts';
import { buildRouter } from './build-router.ts';

import { ensureStartProjects } from './start-projects.ts';
import { prepareStoredData } from './trash.ts';
import { makePreviewCache } from './preview-cache.ts';

import { makeSessionLogs } from './session-logs.ts';
import { makeStopWork } from './stop-work.ts';
import { buildServices } from './wire-services.ts';
import { forgetFailedLog } from './run-side.ts';
import { buildWorkSide } from './work-side.ts';
import { listInRoot } from './shared-engines.ts';
import { openStores } from './stores.ts';
import { buildStorage } from './storage.ts';
import { buildUpdate } from './update.ts';
import { buildTransfer } from './transfer.ts';

import type { StorageDoors } from './storage.ts';
import type { UpdateDoors } from './update.ts';
import type { TransferDeps } from './transfer.ts';
import type { HardwareDoor } from './hardware.ts';
import type { TemplateDoor } from './template-catalog.ts';
import type { StudioProcesses } from './memory-processes.ts';
import type { DeletionOverrides } from './model-deletion.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { InstallOverrides } from './environment.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { RouterDeps } from './rpc/router.ts';
import type { RouterContext } from './router-context.ts';
import type { PreviewCache } from './preview-cache.ts';
import type { HttpsRoutes } from './https-status.ts';
import type { NetworkOptions } from './settings.ts';
import type { SessionStores, Stores } from './stores.ts';
import type { StudioConfig } from './config.ts';
import type { LlmOverrides } from './llm-runtime.ts';
import type { McpOverrides } from './mcp-runtime.ts';
import type { HelperHubOverrides } from './helper-hub.ts';
import type { LoraHubOverrides } from './lora-hub.ts';
import type { LoraOverrides } from './loras.ts';
import type { ModelFileOverrides } from './model-files.ts';
import type { StudioLogs } from './logger.ts';
import type { SessionLogs } from './session-logs.ts';
import type { DiskStatus, ShutdownReason, ShutdownResult } from '@onart/contracts';
import type {
  AdapterRegistry,
  AnonymousSessions,
  EventBus,
  ExportFrame,
  FileRevealer,
  FolderOpener,
  FolderMeter,
  FrameBytes,
  GalleryFiles,
  GetAsset,
  GetPreview,
  GpuProbe,
  HubImageUseCase,
  MaterialSource,
  LivePreviews,
  MemoryProbe,
  MissingFiles,
  RecordAgentCall,
  Timers,
  UpdateGate,
} from '@onart/core';
import type { StudioDatabase } from '@onart/infra';
import type { Logger } from 'pino';

/** What `wire` gets from `start`: the bound port and what is open by then. */
export interface WireContext {
  config: StudioConfig;
  logs: StudioLogs;
  database: StudioDatabase;
  /** Where the engine home and the output-root rules come from (dev or packaged). */
  layout: RuntimeLayout;
  engines: EngineSetupFactory;
  /** The model adapters; the static registry unless a test brings its own. */
  adapters?: AdapterRegistry | undefined;
  /** Reads the GPU; the real nvidia-smi unless a test brings its own. */
  gpu?: GpuProbe | undefined;
  /**
   * Reads the PC's hardware (PowerShell, nvidia-smi, the engine's drive): absent, nothing is read and the studio assumes the NVIDIA
   * path. Only `main.ts` without `--port` brings the real one; a test or the world brings a fake.
   */
  hardware?: HardwareDoor | undefined;
  /** Where the catalog of templates reads from; absent, it is the shipped entries and never refreshes. `main.ts` brings the real ones, with only the local parts (the store) under `--port`. */
  templates?: TemplateDoor | undefined;
  /** Idle and gate timers; real ones unless a test moves time by hand. */
  timers?: Timers | undefined;
  /** The LoRA folders and opener; the real ones unless a test brings its own. */
  loras?: LoraOverrides | undefined;
  /** Shows a frame's file in Explorer; the real one unless a test brings its own. */
  revealer?: FileRevealer | undefined;
  /** Opens a folder in Explorer (the path rows' «open»); the real one unless a test brings its own. */
  folderOpener?: FolderOpener | undefined;
  /** The engine installer's runner and machine facts; the real git, uv and drives unless a test brings its own. */
  installer?: InstallOverrides | undefined;
  /** The model roots, sources and downloader; the real model folders and network unless a test brings its own. */
  models?: ModelFileOverrides | undefined;
  /** The Hugging Face side of both hubs (API host, `fetch`, roots, filler knobs); the real network unless a test brings its own. */
  hub?: LoraHubOverrides | undefined;
  /** The helper-model catalog's lists (OpenModelDB, GitHub) and its Explorer; the real network unless a test brings its own. */
  helpers?: HelperHubOverrides | undefined;
  /** The undo window of a delete and its timers; 60 s on real timers unless a test brings its own. */
  deletion?: DeletionOverrides | undefined;
  /**
   * The studio's own llama-server: none of it can start without a `launcher` here, and only `main.ts` without
   * `--port` brings the real one; a test brings a fake launcher, probe and process table.
   */
  llm?: LlmOverrides | undefined;
  /**
   * The MCP server the studio supervises: none of it can start without a `launcher` here, and only `main.ts` without
   * `--port` brings the real one; a test brings a fake launcher and process table.
   */
  mcp?: McpOverrides | undefined;
  /** An installed engine behind the app's pin updates by itself; off unless `main.ts` (a studio without `--port`) or a test sets it. */
  followEnginePin?: boolean | undefined;
  /**
   * The submit guard that finds the chosen model files missing; the stat-and-size look over the model roots unless
   * a test brings its own (a test whose model files are not on disk passes `async () => []`).
   */
  missingFiles?: MissingFiles | undefined;
  /** Weighs the folders and reads the free room of their drives (`settings.folders`); the real walk of the disk unless a test brings its own. */
  folderMeter?: FolderMeter | undefined;
  /** The files the models and engine folders are moved with; the real ones unless a test brings its own. */
  moveFiles?: GalleryFiles | undefined;
  /** The walk of the disk and the drives' room behind `storage.usage`; the real folder meter unless a test brings its own. */
  storage?: StorageDoors | undefined;
  /** The release repository behind `update.status` and its checks; the real GitHub in the user's own studio only (`main.ts`), none in a test or a world unless it brings a fake. */
  update?: UpdateDoors | undefined;
  /** Set by the first start after an update (`update-boot.ts`): the version it came from and the one that runs now. */
  updated?: { readonly from: string; readonly to: string } | undefined;
  /** Reads the PC's RAM; the real `node:os` one unless a test or the world brings its own. ONE probe: the status, the LLM hub and the «Дифузія» catalog share it. */
  memory?: MemoryProbe | undefined;
  /**
   * The process table the RAM's «ours» is read from: absent, none (every read is `null`, the models' share is all that is
   * known of ours) and nothing is spawned; only `main.ts` brings the real reader, which the stop of the work ends.
   */
  processes?: StudioProcesses | undefined;
  /** The port the listener got and the interface reader behind the phone's addresses; the config's port and the real interfaces when absent. */
  network?: NetworkOptions | undefined;
  /** Google as the Material icons' source; the real Google unless a test brings its own. */
  material?: MaterialSource | undefined;
  /** `https.status`: the https door, the root's fingerprint and the check runs. */
  https: HttpsRoutes['https'];
  shutdown: (reason?: ShutdownReason) => ShutdownResult;
  /** Serves another data folder in this process (`createApp`'s `switchFolder`); `system.switchDataFolder` calls it after its checks. */
  switchDataFolder: (dataDir: string) => Promise<StudioConfig>;
  /** Aborted by `stop()` or by a switch of the data folder: open event streams end. */
  stopping: AbortSignal;
  /** The door that keeps new work out of a studio an update is about to stop: the router's submits pass it and the update's act closes it. */
  updating: UpdateGate;
}

/** What `wire` builds: the router's use cases, the bus and how to stop the work. */
export interface Wired {
  router: RouterDeps;
  events: EventBus;
  /** The asset lookup behind `GET /assets/<id>`: an imported picture's row. */
  getAsset: GetAsset;
  /** The preview use case behind `GET /files/<id>?w=<size>`: WebP files cached under `<data>/cache/thumbs`. */
  getPreview: GetPreview;
  /** The export behind `GET /files/<id>?format=…`: PNG with our metadata, JPEG, WebP. */
  exportFrame: ExportFrame;
  /** The one reader of stored pictures behind `GET /files/<id>`: a session frame is opened from its sealed file per request. */
  frameBytes: FrameBytes;
  /** The live previews of running jobs, in memory, behind `GET /jobs/<id>/preview`. */
  livePreviews: LivePreviews;
  /** The pictures behind `GET /hub/images/<key>`: the original and its `?w=` previews; `null` for a key the studio never registered. */
  hubImage: HubImageUseCase;
  /** The call log's one writer, behind the HTTP layer's interceptor: one row per agent call. */
  recordAgentCall: RecordAgentCall;
  /** Where the lines about the anonymous session's work go: a failed call of the session is logged there. */
  sessionLogs: SessionLogs;
  /**
   * Stops the work before the database closes: the scheduler cancels what waits and
   * aborts what runs, then every engine stops (ComfyUI: stdin closed, the process exits).
   * Bounded so the whole shutdown (≈ 35 s worst case) fits the launcher's 45 s grace.
   */
  readonly stopWork: () => Promise<void>;
}

/**
 * The log line for a file a frame move could not clean up (the router's `warn`): a line about a session frame goes
 * to the session's own log, and one naming a file inside the session's folder (a frame kept into a project, now a normal
 * one, whose copy stayed behind) goes there with no path; a line about a ref of a kept frame goes there too, even when the ref's
 * row is gone and no lookup would tell it is the session's. Nothing of the session stands in the permanent log, which the purge
 * never reaches.
 */
export const warnFrames =
  (log: Logger, sessionLogs: SessionLogs, dataDir: string) =>
  (message: string, details: Record<string, unknown>): void => {
    const base = log.child({ module: 'frames' });
    const { path, ...rest } = details;
    const away =
      typeof path === 'string' ? relative(resolve(dataDir, ANONYMOUS_FOLDER), resolve(path)) : '..';
    if (!away.startsWith('..') && !isAbsolute(away)) {
      sessionLogs.ofSession(base).warn(rest, message);
      return;
    }
    if (details.ref !== undefined) {
      sessionLogs.ofSession(base).warn(details, message);
      return;
    }
    const owner = details.frameId;
    sessionLogs.of(base, typeof owner === 'string' ? owner : undefined).warn(details, message);
  };

/**
 * The router's log lines that may be about the anonymous session, each written where its owner's lines go: what
 * a helper call's LoRA block came to, a session job its engine could not forget at the purge, and a file a frame move
 * could not clean up (`warnFrames`, over the data folder `dataDir`).
 */
export const routerLines = (
  log: Logger,
  sessionLogs: SessionLogs,
  dataDir: string,
): Pick<RouterContext, 'onLorasBlock' | 'onForgetFailed' | 'warn'> => ({
  onLorasBlock: ({ owner, ...counts }) => {
    // the owner's id routes the line and is never written: a call of an ended session finds no session to route to, and its id
    // would then stand in the permanent log
    sessionLogs.of(log.child({ module: 'prompts' }), owner).info(counts, 'loras block');
  },
  onForgetFailed: forgetFailedLog(log, sessionLogs),
  warn: warnFrames(log, sessionLogs, dataDir),
});

/**
 * The one scope of the anonymous session's ids, and where the lines about its work go. It hears the bus
 * before any stream does, so each side's counts are noted at the publication of every queue status.
 */
const sessionScope = (config: StudioConfig, stores: Stores, bus: EventBus) => {
  const scope = makeAnonymousScope(stores, config.dataDir);
  bus.subscribe((event) => {
    if (event.type === 'queue.status') {
      scope.noteQueue(event.id);
    }
  });
  return { scope, sessionLogs: makeSessionLogs(scope, stores.workspaces) };
};

/**
 * Runs the anonymous session's purge at start or stop: a failure is logged, never fatal: the leftover stays the
 * user's alone (agents never see it) and the next start purges it again. A purge that worked writes nothing to the log: the
 * session leaves no trace there. A failure goes to the session's own log while its rows live (`S` stays, so the next start
 * removes the line with it), else to the studio's with no message (`ofSession`: an `EBUSY` names the locked file's path).
 */
const purgeSession = async (
  purge: AnonymousSessions['purge'],
  log: Logger,
  sessionLogs: SessionLogs,
): Promise<void> => {
  try {
    await purge();
  } catch (error) {
    sessionLogs
      .ofSession(log.child({ module: 'anonymous' }))
      .error({ err: error }, 'the anonymous session could not be purged');
  }
};

/**
 * Opens the studio's work once the router stands: a session a crash left behind goes before anything is served; only then
 * may a studio with no project get its sandbox. The studio is listed in the records of the folders it uses (the other copy's sweep
 * reads them) before it answers that it started, so nothing writes into those folders after that answer.
 */
const openWork = async (
  router: { anonymous: Pick<AnonymousSessions, 'purge'> },
  start: Parameters<typeof ensureStartProjects>[0],
  log: Logger,
  sessionLogs: SessionLogs,
): Promise<void> => {
  await purgeSession(router.anonymous.purge, log, sessionLogs);
  await ensureStartProjects(start, log);
  await listInRoot({ settings: start.settings, layout: start.layout, log });
};

/**
 * The reader of free disk space: the data dir and the output root of every project but the anonymous session's (its slug
 * would reach an agent through `system.status`; its root lies in the data dir anyway).
 */
const buildDiskReader = (config: StudioConfig, stores: Stores, log: Logger) =>
  makeReadDisks({
    probe: makeDiskProbe(),
    roots: () => {
      const hidden = anonymousWorkspaceIds(stores.workspaces.list());
      return [
        { label: 'data', path: config.dataDir },
        ...stores.projects
          .list()
          .filter((project) => !hidden.has(project.workspaceId))
          .map((project) => ({ label: project.slug, path: project.outputRoot.win })),
      ];
    },
    onError: (drive, error) => {
      log.warn({ err: error, drive }, 'cannot read the free space of a drive');
    },
  });

/** Logs a warning per drive under 5 GB once at start (`system.status` repeats it on demand); answers `read`. */
const warnLowDisks = <Read extends () => Promise<DiskStatus[]>>(read: Read, log: Logger): Read => {
  void read().then((disks) => {
    for (const disk of disks.filter((one) => one.low)) {
      log.warn({ drive: disk.drive, freeMb: disk.freeMb, holds: disk.holds }, 'low disk space');
    }
  });
  return read;
};

/**
 * The persisted event bus over the open database and the anonymous session's (the events of its workspace are kept in
 * that one, in memory); a failing subscriber is logged, never fatal.
 */
const buildBus = (database: StudioDatabase, session: SessionStores, log: Logger): EventBus => {
  const eventsLog = log.child({ module: 'events' });
  return makeSqliteEventBus({
    db: database.db,
    session: () => session.current()?.database.db,
    clock: systemClock,
    onListenerError: (error) => {
      eventsLog.error({ err: error }, 'an event subscriber failed');
    },
  });
};

/** The use cases behind `GET /files/<id>`: cached WebP previews and exports with our metadata. */
const buildFrameFiles = ({
  previewCache,
  stores,
  getFrame,
}: {
  previewCache: PreviewCache;
  stores: Stores;
  getFrame: RouterDeps['getFrame'];
}): Pick<Wired, 'getAsset' | 'getPreview' | 'exportFrame' | 'frameBytes'> => ({
  getAsset: makeGetAsset({ assets: stores.assets }),
  getPreview: makeGetPreview({
    getFrame,
    files: stores.files,
    resizer: makeSharpResizer(),
    thumbsDir: previewCache.thumbsDir,
    encodes: previewCache.encodes,
    session: {
      pictures: stores.sessionPictures,
      projects: stores.projects,
      transcoder: stores.transcoder,
    },
  }),
  exportFrame: makeExportFrame({
    getFrame,
    transcoder: stores.transcoder,
    frameBytes: stores.frameBytes,
  }),
  frameBytes: stores.frameBytes,
});

/** The call log's one writer: a new row, a changed outcome or a turn made is announced as `agent.call`. */
const buildRecordAgentCall = (stores: Stores, bus: EventBus): RecordAgentCall =>
  makeRecordAgentCall({
    calls: stores.agentCalls,
    clock: systemClock,
    onNews: (call) => {
      bus.publish({ type: 'agent.call', data: call });
    },
  });

/** What reaches outside the studio for the router: Explorer's doors (the real ones unless a test brings its own) and the test's Google, if any. */
const outsideDoors = (
  context: Pick<WireContext, 'revealer' | 'folderOpener' | 'material'>,
): {
  revealer: FileRevealer;
  folderOpener: FolderOpener;
  material: MaterialSource | undefined;
} => ({
  revealer: context.revealer ?? makeFileRevealer(),
  folderOpener: context.folderOpener ?? makeFolderOpener(),
  material: context.material,
});

/** What the router is told of the studio's own life: how to stop it, how to move it to another data folder, and when its streams end. */
const lifecycleOf = ({
  shutdown,
  switchDataFolder,
  stopping,
  updating,
}: Pick<WireContext, 'shutdown' | 'switchDataFolder' | 'stopping' | 'updating'>) => ({
  shutdown,
  switchDataFolder,
  stopping,
  updating,
});

/** What the transfer to another PC is built over, out of the wiring's own parts. */
type TransferWiring = Pick<WireContext, 'database' | 'config' | 'layout' | 'stopping'> &
  Pick<TransferDeps, 'settings' | 'bus' | 'log'> & {
    readonly router: Pick<TransferDeps, 'galleryMove'>;
  };

/** The `transfer` group: the settings and a gallery written for another PC and read from one. */
const transferDoor = (deps: TransferWiring) =>
  buildTransfer({
    db: deps.database.db,
    dataDir: deps.config.dataDir,
    settings: deps.settings,
    bus: deps.bus,
    galleryMove: deps.router.galleryMove,
    ids: randomIds,
    version: deps.layout.version,
    stopping: deps.stopping,
    log: deps.log.child({ module: 'transfer' }),
  });

/**
 * The doors that work in the background from the start: the disk usage, counted from here on, whose acts delete only through
 * the guarded purge, and the release check, at start, daily and on demand, whose answer is a status, never a fault; and the transfer,
 * whose gallery acts run as jobs of their own.
 */
const backgroundDoors = (
  deps: Parameters<typeof buildStorage>[0] & Parameters<typeof buildUpdate>[0] & TransferWiring,
) => {
  const storage = buildStorage(deps);
  const update = buildUpdate(deps);
  return {
    storage,
    update,
    routes: { ...storage.routes, ...update.routes, ...transferDoor(deps) },
  };
};

/**
 * Wires `core` use cases over `infra` once the port and the database are ours: repositories,
 * the persisted bus, the sandbox project, the engines (built, never started), the static
 * adapter registry, the sequential executor and every use case the router calls.
 */
export const wire = async (context: WireContext): Promise<Wired> => {
  const { config, logs, database, layout } = context;
  const log = logs.logger;
  const stores = openStores(database, config, layout);
  await prepareStoredData(stores, config, log);
  const bus = buildBus(database, stores.session, log);
  const { scope, sessionLogs } = sessionScope(config, stores, bus);
  const side = await buildWorkSide({ ...context, stores, bus, log, scope, sessionLogs });
  const { adapters, settings, setup, gpu, hardware, previews, queueLog, scheduler, spend } = side;
  const { runLocal, chosenVariants, missingFiles, partsOfJob, decoderFacts } = side;
  const memory = context.memory ?? makeOsMemoryProbe();
  const services = await buildServices({
    config,
    layout,
    database,
    stores,
    bus,
    log,
    side,
    overrides: context,
    listeningPort: context.network?.listeningPort ?? (() => config.listenPort),
    memory,
  });
  const { loras, llm, mcp, modelServices: hubs, modelMemory, processes } = services;
  const previewCache = makePreviewCache(config, log);
  const router = buildRouter({
    modelMemory,
    partsOf: partsOfJob,
    config,
    layout,
    stores,
    previewCache,
    bus,
    setup,
    adapters,
    scheduler,
    runLocal,
    loras,
    chosenVariants,
    decoderFacts,
    missingFiles,
    ...hubs,
    llm,
    mcp,
    settings,
    spend,
    ...outsideDoors(context),
    gpu,
    memory,
    hardware,
    readDisks: warnLowDisks(buildDiskReader(config, stores, queueLog), queueLog),
    ...routerLines(log, sessionLogs, config.dataDir),
    scope,
    ...lifecycleOf(context),
  });
  await openWork(router, { config, layout, stores, bus, settings }, log, sessionLogs);
  const doors = backgroundDoors({ ...context, settings, stores, bus, log, router, ...hubs.disk });
  return {
    router: { ...router, ...doors.routes, https: context.https },
    events: bus,
    livePreviews: previews,
    hubImage: hubs.loraHub.image,
    recordAgentCall: buildRecordAgentCall(stores, bus),
    sessionLogs,
    ...buildFrameFiles({ previewCache, stores, getFrame: router.getFrame }),
    stopWork: makeStopWork({
      side,
      loras,
      modelServices: hubs,
      llm,
      mcp,
      memory: modelMemory,
      processes,
      purge: () => purgeSession(router.anonymous.purge, log, sessionLogs),
      storage: doors.storage,
      update: doors.update,
      log: log.child({ module: 'engine' }),
    }),
  };
};
