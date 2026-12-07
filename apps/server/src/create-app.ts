import { createServer } from 'node:http';

import { getRequestListener } from '@hono/node-server';
import { OTHER_COPY_NOTICE_MS } from '@onart/contracts';

import { keepFolders, notReady } from './folder-unit.ts';
import { lanControl } from './lan-control.ts';
import { listen, LOOPBACK } from './listen.ts';
import { runtimeLayout, withOwnEngineHome } from './runtime-layout.ts';

import type { Handler } from './folder-unit.ts';
import type { RunRecordMove } from './launcher/pid-file.ts';
import type { HardwareDoor } from './hardware.ts';
import type { TemplateDoor } from './template-catalog.ts';
import type { StudioProcesses } from './memory-processes.ts';
import type { HelperHubOverrides } from './helper-hub.ts';
import type { DeletionOverrides } from './model-deletion.ts';
import type { EngineSetupFactory, FalOptions } from './engines.ts';
import type { InstallOverrides } from './environment.ts';
import type { StudioConfig } from './config.ts';
import type { LlmOverrides } from './llm-runtime.ts';
import type { McpOverrides } from './mcp-runtime.ts';
import type { LoraOverrides } from './loras.ts';
import type { LoraHubOverrides } from './lora-hub.ts';
import type { ModelFileOverrides } from './model-files.ts';
import type { MdnsOpener } from './lan-name.ts';
import type { NetworkGuardOverrides } from './lan-control.ts';
import type { LanListener, PortedListener } from './listen.ts';
import type { InterfaceReader } from './network-addresses.ts';
import type { StudioLogs } from './logger.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { StorageDoors } from './storage.ts';
import type { UpdateDoors } from './update.ts';
import type { ShutdownReason, ShutdownResult } from '@onart/contracts';
import type {
  AdapterRegistry,
  Clock,
  EventBus,
  FileRevealer,
  FolderOpener,
  FolderMeter,
  GalleryFiles,
  GpuProbe,
  MaterialSource,
  MemoryProbe,
  MissingFiles,
  Timers,
} from '@onart/core';
import type { Server } from 'node:http';
import type { HttpBindings } from '@hono/node-server';

/** A started studio: where it listens and what its start changed. */
export interface RunningStudio {
  /** What the studio always listens on: `127.0.0.1`, the PC's own door; the network listener comes and goes with `network.lan`. */
  readonly host: string;
  readonly port: number;
  /** `http://127.0.0.1:<port>`: this PC's own address, whatever `host` is. */
  readonly url: string;
  /** Migrations this start applied; empty when the database was current. */
  readonly migrationsApplied: string[];
  readonly logFile: string;
  /**
   * The studio's event bus, for in-process publishers (the engine supervisor and the jobs
   * publish on it already) and for tests that drive the `events` stream.
   */
  readonly events: EventBus;
}

/** The studio process: started once, stopped once. */
export interface StudioApp {
  start(): Promise<RunningStudio>;
  /** Closes the listener (in-flight answers finish), the database and the logs; idempotent. */
  stop(): Promise<void>;
}

/** What the process around the app does when `system.shutdown` has stopped it. */
export interface StudioAppOptions {
  /** Builds the engines; the real ComfyUI and stub unless a test brings its own. */
  engines?: EngineSetupFactory;
  /**
   * Where fal's queue API is and how it is reached (the fake fal server of a test); the real address and `fetch` unless a test brings
   * its own. Read by the real engine setup only: a test with its own `engines` sets up its own.
   */
  fal?: FalOptions;
  /** Where OpenRouter's API is and how it is reached (the fake OpenRouter server of a test), as `fal` says of fal's. */
  openrouter?: FalOptions;
  /** Where the services on the OpenAI images wire are and how they are reached (one fake server answers for OpenAI, Together and Recraft), as `fal` says of fal's. */
  openaiImages?: FalOptions;
  /** Where Black Forest Labs' API is and how it is reached (the fake BFL server of a test), as `fal` says of fal's. */
  bfl?: FalOptions;
  /** Where Google Gemini's API is and how it is reached (the fake Gemini server of a test), as `fal` says of fal's. */
  gemini?: FalOptions;
  /** Where Ideogram's API is and how it is reached (the fake Ideogram server of a test), as `fal` says of fal's. */
  ideogram?: FalOptions;
  /** Where Runware's API is and how it is reached (the fake Runware server of a test), as `fal` says of fal's. */
  runware?: FalOptions;
  /** Where Replicate's API is and how it is reached (the fake Replicate server of a test), as `fal` says of fal's. */
  replicate?: FalOptions;
  /** Where Higgsfield's API is and how it is reached (the fake Higgsfield server of a test), as `fal` says of fal's. */
  higgsfield?: FalOptions;
  /** The model adapters; the static registry (`buildAdapterRegistry`) unless a test brings its own. */
  adapters?: AdapterRegistry;
  /** Reads the GPU; the real nvidia-smi unless a test brings its own (tests never query it). */
  gpu?: GpuProbe;
  /**
   * Reads the PC's hardware (adapters, RAM, OS, the engine's drive): absent, nothing is read and the studio assumes the NVIDIA
   * path. Only `main.ts` without `--port` brings the real one, so a test never reports the machine it runs on.
   */
  hardware?: HardwareDoor | undefined;
  /**
   * Where the catalog of templates reads the templates index, Hugging Face, its stored entries and the pictures from: absent, the
   * catalog is the entries that ship with the app and never refreshes. `main.ts` brings the real ones, with only the local parts (the store) under `--port`.
   */
  templates?: TemplateDoor | undefined;
  /** Reads the PC's RAM; the real `node:os` probe unless a test or the world brings its own (the fit marks of the catalogs read it). */
  memory?: MemoryProbe;
  /** The process table of the RAM's «ours»; none unless a test or `main.ts` brings one (`main.ts` brings the real reader), so a test starts no PowerShell. */
  processes?: StudioProcesses;
  /** Idle and gate timers; real ones unless a test moves time by hand. */
  timers?: Timers;
  /** The LoRA folders and the folder opener; the real model folders and Explorer unless a test brings its own. */
  loras?: LoraOverrides;
  /** Shows a frame's file in Explorer; the real one unless a test brings its own. */
  revealer?: FileRevealer;
  /** Opens a folder in Explorer for the path rows' «open»; the real one unless a test brings its own. */
  folderOpener?: FolderOpener;
  /** The engine installer's runner and machine facts; the real git, uv and drives unless a test brings its own. */
  installer?: InstallOverrides;
  /** The model roots, sources and downloader; the real model folders and network unless a test brings its own. */
  models?: ModelFileOverrides;
  /** The Hugging Face side of both hubs (API host, `fetch`, roots, filler knobs); the real network unless a test brings its own. */
  hub?: LoraHubOverrides;
  /** The helper models' sources besides Hugging Face (OpenModelDB, GitHub) and the Explorer opener; the real ones unless a test brings its own. */
  helpers?: HelperHubOverrides;
  /** Google as the Material icons' source (the look picker's whole set); the real Google unless a test brings its own. */
  material?: MaterialSource;
  /** The undo window of a delete and its timers; 60 s on real timers unless a test brings its own. */
  deletion?: DeletionOverrides;
  /**
   * The studio's own llama-server: the launcher, probe and process table it starts and watches it with. Absent,
   * the studio has no launcher and can never start one; only `main.ts` without `--port` brings the real one.
   */
  llm?: LlmOverrides | undefined;
  /**
   * The MCP server the studio supervises: the launcher, probe and process table it starts and watches it with. Absent,
   * the studio has no launcher and can never start one; only `main.ts` without `--port` brings the real one.
   */
  mcp?: McpOverrides | undefined;
  /**
   * An installed engine behind the app's pin updates by itself (built aside once the studio is quiet). On only where `main.ts`
   * sets it (a studio started without `--port`); off in tests and worlds unless a test asks for it.
   */
  followEnginePin?: boolean | undefined;
  /**
   * The submit guard that finds the chosen model files missing; the stat-and-size look over the model roots unless
   * a test brings its own (a test whose model files are not on disk passes `async () => []`).
   */
  missingFiles?: MissingFiles;
  /** Weighs the folders and reads their drives' free room (`settings.folders`); the real walk of the disk unless a test brings its own. */
  folderMeter?: FolderMeter;
  /** The files the models and engine folders are moved with (copy, check, scan); the real ones unless a test brings its own. */
  moveFiles?: GalleryFiles;
  /** The walk of the disk and the drives' room behind `storage.usage`; the real folder meter unless a test brings its own. */
  storage?: StorageDoors | undefined;
  /** The release repository behind `update.status`; the real GitHub unless `--port` pins the port (`main.ts`), a test brings a fake feed. */
  update?: UpdateDoors | undefined;
  /** Called once `system.shutdown` has stopped the app; `main.ts` exits the process with 0. */
  onShutdown?: () => void;
  /** The SPA build served under `/app/`; the layout's `webDist` unless a test brings its own. */
  webDist?: string;
  /**
   * Where the migrations, the SPA build and the engine home lie. Absent: the process's own layout with ComfyUI's default home in this
   * studio's data folder (`withOwnEngineHome`), never the repo's real one: only the user's `main.ts` passes its layout.
   */
  layout?: RuntimeLayout;
  /** Reads this PC's network interfaces (the Host check and the phone's addresses); the real ones unless a test brings its own. */
  interfaces?: InterfaceReader;
  /**
   * Opens the mDNS socket that announces `onart.local` while access from other devices is on. Absent, nothing is
   * announced: only `main.ts` without `--port` brings the real one, so a test never touches UDP 5353.
   */
  mdns?: MdnsOpener;
  /**
   * The interface the network listener binds while `network.lan` is on: every IPv4 one (`0.0.0.0`) unless a test names a loopback
   * address (`127.0.0.2`), which also frees a studio started with `--port` to follow `network.lan`.
   */
  lanHost?: string;
  /** The port of the https listener for other devices: the config's `ports.https` unless a test names one (0 lets the OS pick, `null` opens none). */
  httpsPort?: number | null;
  /**
   * A stand-in for a plain-http network listener (a door that only records open and shut and never binds an address): the studio
   * then follows `network.lan` although its port is pinned, and `network.port` is only stored (`lan-control.ts`).
   */
  lanDoor?: LanListener;
  /** A stand-in for the https listener, which other devices come by (a world's: it binds nothing and may refuse to open); same rules as `lanDoor`. */
  httpsDoor?: PortedListener;
  /**
   * What tells one network from another (the profile's name and the gateway's address): with it, access from other devices
   * that is on and unguarded is closed on a network the studio was not used on. Absent, no network is ever judged: only
   * `main.ts` without `--port` brings the real ones.
   */
  network?: NetworkGuardOverrides | undefined;
  /** Called once the studio's port has moved (`network.port`); `main.ts` updates the record the launcher reads. */
  onPort?: (port: number) => Promise<void>;
  /**
   * What belongs to one data folder (its reader of the PC, its llama-server and MCP records, its network record, its run record's
   * port): built again for each folder the studio serves, over that folder's config, and laid over the options above. Absent: the
   * options above serve every folder.
   */
  bound?: (config: StudioConfig) => FolderOptions;
  /**
   * Reads the config of a data folder the studio switches to (and back to); the same loader the start used, over the folder.
   * Absent: `loadConfig` with this studio's layout, pinned to the listener's port when the studio was started with one.
   */
  loadConfig?: (dataDir: string) => Promise<StudioConfig>;
  /** The run record the launcher reads, taken out of the folder the studio leaves and written into the one it serves (`main.ts`). */
  runRecord?: RunRecordMove;
  /** The level of `logs/studio.log` (pino's names); `info` unless a test reads the `debug` lines. */
  logLevel?: string;
  /** The time of the password gate (device sessions' age, the waits after wrong passwords); the real clock unless a test moves time by hand. */
  accessClock?: Clock;
}

/** The options that follow the data folder the studio serves (see {@link StudioAppOptions.bound}). */
export type FolderOptions = Pick<
  StudioAppOptions,
  | 'hardware'
  | 'templates'
  | 'llm'
  | 'mcp'
  | 'processes'
  | 'storage'
  | 'update'
  | 'network'
  | 'onPort'
>;

/** How long `stop()` lets open connections finish before it cuts them. */
const CLOSE_GRACE_MS = 2000;

/** The Node server over `serve`, the request handler the app swaps in once it is wired. */
const makeServer = (serve: Handler): Server => {
  const listener = getRequestListener((request, env) => serve(request, env as HttpBindings));
  return createServer((incoming, outgoing) => {
    void listener(incoming, outgoing);
  });
};

/** How often a closing server drops connections that went idle (an ended event stream's). */
const IDLE_SWEEP_MS = 25;

/**
 * Stops accepting; in-flight answers (the `system.shutdown` reply among them) still finish.
 * A keep-alive connection whose answer ends after `close()` (an event stream ended by
 * `stop()`) would otherwise linger idle until the grace cut, so idle ones are swept.
 */
const closeServer = (server: Server): Promise<void> =>
  new Promise((resolve) => {
    const cut = setTimeout(() => {
      server.closeAllConnections();
    }, CLOSE_GRACE_MS);
    const sweep = setInterval(() => {
      server.closeIdleConnections();
    }, IDLE_SWEEP_MS);
    server.close(() => {
      clearTimeout(cut);
      clearInterval(sweep);
      resolve();
    });
    server.closeIdleConnections();
  });

/** Logs that the studio started and describes it for the caller of `start()`. */
const announce = ({
  host,
  port,
  config,
  logs,
  layout,
  applied,
  events,
}: {
  host: string;
  port: number;
  config: StudioConfig;
  logs: StudioLogs;
  layout: RuntimeLayout;
  applied: string[];
  events: EventBus;
}): RunningStudio => {
  const url = `http://127.0.0.1:${String(port)}`;
  logs.logger
    .child({ module: 'server' })
    .info({ url, host, dataDir: config.dataDir, version: layout.version }, 'studio started');
  return { host, port, url, migrationsApplied: applied, logFile: logs.file, events };
};

/**
 * The composition root: the only place that wires `core` over `infra`.
 * `start()` binds 127.0.0.1 first — a busy port fails before anything touches the data
 * dir — then opens the logs, the database (WAL, migrations) and serves the API. The part that belongs to the
 * data folder is one unit (`folder-unit.ts`) that a switch of the folder closes and opens again behind the same listener.
 */
export const createApp = (config: StudioConfig, options: StudioAppOptions = {}): StudioApp => {
  const layout = options.layout ?? withOwnEngineHome(runtimeLayout());
  let handler = notReady;
  const server = makeServer((request, env) => handler(request, env));
  const lan = lanControl(server, options, config);
  let stopping: Promise<void> | undefined;

  // `system.shutdown`: answer first, then stop on the next turn of the event loop; the
  // listener closes gracefully, so the reply is still delivered, then the engines stop and the
  // database closes (`closeAll`).
  // Another copy's ask waits `OTHER_COPY_NOTICE_MS` first, so the app window hears `stopping` and closes with the studio.
  const shutdown = (reason?: ShutdownReason): ShutdownResult => {
    folders
      .current()
      ?.logs.logger.child({ module: 'server' })
      .info({ reason }, 'shutdown requested');
    const begin = (): void => {
      void stop().then(() => options.onShutdown?.());
    };
    if (reason === undefined) {
      setImmediate(begin);
    } else {
      setTimeout(begin, OTHER_COPY_NOTICE_MS).unref();
    }
    return { stopping: true, pid: process.pid };
  };
  const folders = keepFolders({
    config,
    options,
    layout,
    lan,
    shutdown,
    serve: (next) => {
      handler = next;
    },
  });

  const closeAll = async (): Promise<void> => {
    await folders.settled(); // a switch finishes first: the folder it opens is the one that closes here
    folders.endStreams();
    await lan.close();
    if (server.listening) {
      await closeServer(server);
    }
    // Engine first, then the database: a job that is cut off still writes its last state.
    await folders.close('studio stopped');
  };

  const stop = (): Promise<void> => {
    stopping ??= closeAll().finally(() => {
      stopping = undefined;
    });
    return stopping;
  };

  const start = async (): Promise<RunningStudio> => {
    const port = lan.held(await listen(server, config.listenPort, LOOPBACK));
    try {
      const opened = await folders.start();
      return announce({
        host: LOOPBACK,
        port,
        config,
        logs: opened.logs,
        layout,
        applied: opened.database.applied,
        events: opened.events,
      });
    } catch (error) {
      await stop();
      throw error;
    }
  };

  return { start, stop };
};
