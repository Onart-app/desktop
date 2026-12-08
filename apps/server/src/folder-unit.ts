import { join } from 'node:path';

import { makeUpdateGate } from '@onart/core';
import { openStudioDatabase, STUDIO_DATABASE_FILE, systemClock } from '@onart/infra';

import { openDeviceSessions } from './device-sessions.ts';
import { defaultEngineSetup } from './engines.ts';
import { createHttpApp } from './http/create-http-app.ts';
import { allowedHosts, httpsHosts } from './http/guards.ts';
import { openLogs } from './logger.ts';
import { createRouter } from './rpc/router.ts';
import { guardingHash } from './settings-access.ts';
import { maintenanceOf } from './settings-agent.ts';
import { remoteRightsOf } from './settings-remote.ts';
import { makeUnlockLimiter } from './unlock-limit.ts';
import { openAfterUpdate } from './update-boot.ts';
import { wire } from './wire.ts';
import { wireOverrides } from './wire-overrides.ts';

import type { HttpBindings } from '@hono/node-server';
import type { ShutdownReason, ShutdownResult } from '@onart/contracts';
import type { EventBus } from '@onart/core';
import type { StudioDatabase } from '@onart/infra';
import type { StudioAppOptions } from './create-app.ts';
import type { StudioConfig } from './config.ts';
import type { DeviceSessions } from './device-sessions.ts';
import type { EngineSetupFactory } from './engines.ts';
import type { LanControl } from './lan-control.ts';
import type { StudioLogs } from './logger.ts';
import type { RuntimeLayout } from './runtime-layout.ts';
import type { Wired } from './wire.ts';

/** What answers a request: the app's handler once the folder is open. */
export type Handler = (request: Request, env: HttpBindings) => Response | Promise<Response>;

/** What a request meets before the folder is open. */
export const notReady: Handler = () => new Response('starting', { status: 503 });

/** The engines a studio builds: the test's own, else the real ones with the addresses the providers' clients were given. */
const enginesOf = (options: StudioAppOptions): EngineSetupFactory =>
  options.engines ??
  ((context) =>
    defaultEngineSetup({
      ...context,
      fal: options.fal,
      openrouter: options.openrouter,
      openaiImages: options.openaiImages,
      bfl: options.bfl,
      gemini: options.gemini,
      ideogram: options.ideogram,
      runware: options.runware,
      replicate: options.replicate,
      higgsfield: options.higgsfield,
    }));

/** The hosts the Host check answers now: the studio's port, and the https door's port while it is open. */
const hostsOf = (
  lan: Pick<LanControl, 'port' | 'name' | 'httpsPort'>,
  extra: readonly string[],
  own: readonly string[],
): ReadonlySet<string> => {
  const names = lanNames(lan.name);
  return new Set([
    ...allowedHosts(lan.port(), extra, own, names),
    ...httpsHosts(lan.httpsPort(), own, names),
  ]);
};

/** The mDNS name as the list the Host check takes. */
const lanNames = (name: () => string | null): string[] => {
  const held = name();
  return held === null ? [] : [held];
};

/**
 * Builds the HTTP handler from the wired use cases: the router, the files, the SPA and the guards.
 * Split from `wire` so that wiring never touches HTTP. The device sessions come back too: the studio's stop waits for their
 * writes after the work's (a late write logs, so it must land before the log closes).
 */
const httpHandler = (
  {
    router,
    getAsset,
    getPreview,
    exportFrame,
    frameBytes,
    livePreviews,
    hubImage,
    recordAgentCall,
    sessionLogs,
  }: Pick<
    Wired,
    | 'router'
    | 'getAsset'
    | 'getPreview'
    | 'exportFrame'
    | 'frameBytes'
    | 'livePreviews'
    | 'hubImage'
    | 'recordAgentCall'
    | 'sessionLogs'
  >,
  context: {
    /** The doors: the port the studio holds now (it moves with `network.port`) and the mDNS name held now, which the Host check answers. */
    lan: Pick<LanControl, 'port' | 'name' | 'httpsPort' | 'tls'>;
    logs: StudioLogs;
    layout: RuntimeLayout;
    config: StudioConfig;
    options: StudioAppOptions;
  },
): { handler: Handler; sessions: DeviceSessions } => {
  const log = context.logs.logger.child({ module: 'http' });
  const clock = context.options.accessClock ?? systemClock;
  // the devices the password let in: the studio's stop waits for their writes
  const sessions = openDeviceSessions({ dataDir: context.config.dataDir, clock, log });
  const app = createHttpApp({
    router: createRouter(router),
    health: router.health,
    hosts: () =>
      hostsOf(context.lan, router.settings.allowedHosts(), router.settings.ownAddresses()),
    recheckHosts: () =>
      hostsOf(context.lan, router.settings.allowedHosts(), router.settings.refreshAddresses()),
    getFrame: router.getFrame,
    getAsset,
    getPreview,
    exportFrame,
    frameBytes,
    livePreviews,
    hubImage,
    material: router.looks,
    findReport: router.reportDownload,
    scope: router.scope,
    sessionLogs,
    recordAgentCall,
    maintenance: () => maintenanceOf(router.settings.config()),
    // what other devices may do (the user's five rights): read at each call, so a switch acts at once
    rights: () => remoteRightsOf(router.settings.config()),
    webDist: context.options.webDist ?? context.layout.webDist,
    // the password for other devices: the hash and the switch are read at each request, so a change of either acts at once
    access: {
      passwordHash: () => guardingHash(router.settings.config().access),
      ownAddresses: router.settings.ownAddresses,
      refreshAddresses: router.settings.refreshAddresses,
      sessions,
      limiter: makeUnlockLimiter(clock),
      log,
    },
    https: { identity: context.lan.tls.identity, checks: context.lan.tls.checks, log },
    log,
  });
  return { handler: (request, env) => app.fetch(request, env), sessions };
};

/** What belongs to one data folder: its logs, database, wiring and handler; the doors and the listener belong to the studio. */
export interface FolderUnit {
  readonly config: StudioConfig;
  readonly logs: StudioLogs;
  readonly database: StudioDatabase;
  /** Ends the folder's open event streams. */
  readonly streams: AbortController;
  readonly events: EventBus;
  readonly handler: Handler;
  /** Stops the folder's work (jobs, engines, helpers, timers) and waits for the device sessions' writes. */
  readonly stopWork: () => Promise<void>;
}

/** The parts of a unit that may be open when an open fails midway. */
type OpenParts = Pick<FolderUnit, 'logs'> & Partial<Pick<FolderUnit, 'database' | 'stopWork'>>;

/** Ends a folder's work, closes its database (checkpointed) and its logs, after one last line saying why. */
const closeUnit = async ({ logs, database, stopWork }: OpenParts, why: string): Promise<void> => {
  await stopWork?.();
  database?.close();
  logs.logger.child({ module: 'server' }).info(why);
  await logs.close();
};

/** What the unit's keeper is made of. */
export interface FolderDeps {
  /** The config the studio started with. */
  readonly config: StudioConfig;
  readonly options: StudioAppOptions;
  readonly layout: RuntimeLayout;
  readonly lan: LanControl;
  readonly shutdown: (reason?: ShutdownReason) => ShutdownResult;
  /** Receives the request handler of the unit once it is open. */
  readonly serve: (handler: Handler) => void;
}

/**
 * Opens the logs, the database, the wiring and the handler of the data folder, and puts the doors on its settings and bus. A
 * failure closes what was opened and leaves no unit.
 */
const openUnit = async (deps: FolderDeps, folder: StudioConfig): Promise<FolderUnit> => {
  const { options, layout, lan, shutdown } = deps;
  const bound = options.bound?.(folder);
  const own: StudioAppOptions = bound === undefined ? options : { ...options, ...bound };
  const logs = openLogs(folder.dataDir, options.logLevel);
  const streams = new AbortController();
  const parts: { database?: StudioDatabase; stopWork?: () => Promise<void> } = {};
  try {
    const { database, updated } = await openAfterUpdate({
      dataDir: folder.dataDir,
      version: layout.version,
      clock: systemClock,
      log: logs.logger.child({ module: 'update' }),
      open: () =>
        openStudioDatabase({
          file: join(folder.dataDir, STUDIO_DATABASE_FILE),
          clock: systemClock,
          migrationsDir: layout.migrationsDir,
        }),
    });
    parts.database = database;
    logs.logger.child({ module: 'db' }).info({ applied: database.applied }, 'database ready');
    const wired = await wire({
      config: folder,
      logs,
      database,
      layout,
      engines: enginesOf(own),
      ...wireOverrides(own, lan),
      updated,
      shutdown,
      stopping: streams.signal,
      updating: makeUpdateGate(),
    });
    // what the wire started stops even when a later step throws
    parts.stopWork = wired.stopWork; // what the wire started stops even when a later step throws
    const http = httpHandler(wired, { lan, logs, layout, config: folder, options: own });
    const stopWork = (): Promise<void> => wired.stopWork().finally(http.sessions.settled);
    parts.stopWork = stopWork;
    const log = logs.logger.child({ module: 'server' });
    await lan.begin(wired.router.settings, wired.events, {
      log,
      onPort: own.onPort,
      network: own.network,
    });
    return {
      config: folder,
      logs,
      database,
      streams,
      events: wired.events,
      handler: http.handler,
      stopWork,
    };
  } catch (error) {
    logs.logger.child({ module: 'server' }).error({ err: error }, 'start failed');
    streams.abort();
    await lan.close(); // the doors a half-done `begin` opened
    await closeUnit({ logs, ...parts }, 'studio stopped');
    throw error;
  }
};

/** The studio's data folder: the unit in force and the first open. */
export interface Folders {
  /** The unit in force; undefined before the start and after the stop. */
  readonly current: () => FolderUnit | undefined;
  /** Opens the folder the studio started with. */
  readonly start: () => Promise<FolderUnit>;
  /** Ends the open event streams of the unit in force. */
  readonly endStreams: () => void;
  /** Stops the unit in force's work and closes its database and logs. */
  readonly close: (why: string) => Promise<void>;
}

/** Holds the unit of the data folder the studio serves. */
export const keepFolders = (deps: FolderDeps): Folders => {
  let unit: FolderUnit | undefined;
  return {
    current: () => unit,
    start: async () => {
      const opened = await openUnit(deps, deps.config);
      unit = opened;
      deps.serve(opened.handler);
      return opened;
    },
    endStreams: () => {
      unit?.streams.abort();
    },
    close: async (why) => {
      const closing = unit;
      unit = undefined;
      if (closing !== undefined) {
        await closeUnit(closing, why);
      }
    },
  };
};
