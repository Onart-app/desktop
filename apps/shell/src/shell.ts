/**
 * The shell's start-up, all through {@link ShellPorts}: Electron's
 * folders under the data dir, one instance, the permission handler, then the studio server
 * (attach to a running one, else the launcher's `up`). While the launcher works the studio window itself is up and plays
 * the Onart intro on its start page; it holds there until the intro has ended and the backend answers, then loads the
 * studio in place (a page in the same window says why a start failed). The bridge channels, one guarded window on the
 * studio that closes to the tray, and the tray and the orderly quit. Everything the window shows goes through its owner
 * (`window-owner.ts`).
 */
import { startAgent, writeProblem } from './agent-start.ts';
import { stopConfirmer } from './busy-warning.ts';
import { lateCaptureGuard, startCaptureGuard } from './capture-guard.ts';
import { createDataFolderBridge } from './data-folder-switch.ts';
import { createSaveTally, watchDownloads } from './downloads.ts';
import { decidePermission } from './guards.ts';
import { pageOrigins } from './hmr.ts';
import { startInstanceShell } from './instance-shell.ts';
import { registerChannelHandlers, registerSyncHandlers } from './ipc.ts';
import { createLeadStart } from './lead-start.ts';
import { createPortFollow } from './live-port.ts';
import { startShellLook } from './look.ts';
import { applyShellPaths, shellPaths } from './paths.ts';
import { leftoverPage } from './notice-page.ts';
import { markPhase } from './phases.ts';
import { QUIT_STOPS_SERVER, installQuit } from './quit.ts';
import { watchRenderer } from './renderer-gone.ts';
import { errorText } from './shell-log.ts';
import { installTray } from './tray.ts';
import { NO_WATCH, createServerWatch } from './server-watch.ts';
import { registerWindowHandlers } from './window-controls.ts';
import { startTaskbarProgress } from './taskbar-progress.ts';
import { watchUpdateHandOver } from './update-hand-over.ts';
import { createStudioEndpoint } from './studio-endpoint.ts';
import { startWindowZoom } from './zoom.ts';

import type { AgentConfig } from './agent-start.ts';
import type { ConfirmStop } from './busy-warning.ts';
import type { LateCaptureGuard } from './capture-guard.ts';
import type { SaveTally } from './downloads.ts';
import type { InstanceArgs } from './instance-args.ts';
import type { PortFollow } from './live-port.ts';
import type { ShellLook } from './look.ts';
import type { ShellPorts, ShellWindow } from './ports.ts';
import type { LeftoverReport, Quit } from './quit.ts';
import type { ServerWatch, ServerWatchDeps } from './server-watch.ts';
import type { StudioEndpoint } from './studio-endpoint.ts';
import type { WindowOwner } from './window-owner.ts';
import type { WindowZoom } from './zoom.ts';

/** What the shell is started with. */
export interface ShellConfig {
  /**
   * Absolute data dir; Electron writes only below `<dataDir>/shell` of the folder the shell started in. It is the folder in force
   * and moves with a switch of the data folder (see `LifecycleConfig.dataDir`).
   */
  readonly dataDir: string;
  /** The studio's port on 127.0.0.1. */
  readonly port: number;
  /** True when `port` is the shell's `--port` (the launcher gets it too, see `LifecycleConfig`). */
  readonly explicitPort?: boolean;
  /** Absolute path of the CJS preload bundle. */
  readonly preloadPath: string;
  /** The build id of this bundle (the layout marker's `build`); a server of another build is refused. */
  readonly buildId: string;
  /** True on the repo's dev layout: a studio of build `dev` is accepted too (see `LifecycleConfig.acceptDevBuild`). */
  readonly acceptDevBuild?: boolean;
  /** Reads the configured port again before each start (see `LifecycleConfig.readConfigPort`). */
  readonly readConfigPort?: () => Promise<number>;
  /** Told the port the studio is found on (the health probe and the API client follow it). */
  readonly endpoint?: StudioEndpoint;
  /**
   * The pointer file `setDataFolder` writes; present only when the data folder came
   * from the pointer or the default of an installed app. Absent for a dev run or a run given
   * `--data-dir`: such a run must never rewrite the user's pointer, and the bridge says it cannot change the folder.
   */
  readonly pointer?: string;
  /**
   * Set when this is an app instance: attach-only, no tray, no login item, no
   * pointer, close = quit, an off-screen inactive window, an idle quit. `main.ts` sets it only on the dev shell.
   */
  readonly instance?: InstanceArgs;
  /**
   * The agent API: the port and tokens. Absent: no API. `main.ts` sets it only on the dev
   * shell, and the API starts only when the shell also has an `agent` host port.
   */
  readonly agent?: AgentConfig;
  /**
   * Load the SPA from the Vite dev server (`hmr.ts`) and trust its origin besides the studio's. `main.ts`
   * sets it only on the dev shell started with `--hmr` (two locks); the instance path ignores it.
   */
  readonly hmr?: boolean;
  /** When the process was launched (epoch ms, Electron's `process.getCreationTime()`): the phase log counts from it. Absent: no times. */
  readonly launchedAt?: number;
}

/**
 * `started`: the studio window is up. `second-instance`: another shell runs; this one asked it to
 * focus and quit. `failed`: the studio could not be brought up and the user left from the page that said why.
 */
export type ShellStart = 'started' | 'second-instance' | 'failed';

/**
 * Starts the agent API on the user's own window (slot 0, look routes only), when the shell was asked
 * for it. A start that fails (the port is held, no host) never costs the user his window; the reason
 * is left in `<data>/shell/agent/problem.txt`.
 */
const startLeadAgent = async (
  ports: ShellPorts,
  config: ShellConfig,
  lead: { readonly window: ShellWindow; readonly quit: Quit; readonly origin: () => string },
): Promise<void> => {
  const started = await startAgent({
    host: ports.agent,
    files: ports.files,
    agent: config.agent,
    instance: undefined,
    dataDir: config.dataDir,
    build: config.buildId,
    window: lead.window,
    studioUrl: lead.origin,
    // the look routes that read his window are refused while his anonymous session lives; a studio that does not
    // answer cannot rule one out, so that counts as living
    sessionLives: async () => (await ports.api.anonymousActive()) !== false,
    // an agent's quit of the user's window (a restart after a shell change) never purges his anonymous session
    quit: () => void lead.quit.request({ lead: false }),
    log: ports.log,
  });
  if (started.kind === 'failed') {
    ports.log.error('agent-api-start-failed', { reason: started.message });
    await writeProblem(ports.files, config.dataDir, started.message);
  } else if (started.kind === 'on') {
    ports.log.info('agent-api-started', { port: config.agent?.port });
  }
};

/**
 * Starts the shell on `ports`: the user's shell, or (`config.instance`) an app instance
 * (`instance-shell.ts`).
 */
export const startShell = (ports: ShellPorts, config: ShellConfig): Promise<ShellStart> =>
  config.instance === undefined
    ? startLeadShell(ports, config)
    : startInstanceShell(ports, config, config.instance);

/** Starts the backend's watch when the shell has a clock; a shell without one (a test of something else) has none. */
const watchBackend = (ports: ShellPorts, deps: Omit<ServerWatchDeps, 'ports'>): ServerWatch => {
  const { clock } = ports;
  if (clock === undefined) return NO_WATCH;
  return createServerWatch({ ports: { ...ports, clock }, ...deps });
};

/**
 * What keeps the studio window usable: a page that dies is shown again, the taskbar button shows how far the queue's work has
 * come (both need the clock), and the zoom is kept and heard.
 */
const keepWindowAlive = (
  ports: ShellPorts,
  config: ShellConfig,
  lead: { readonly owner: WindowOwner; readonly quit: Quit },
): Promise<WindowZoom> => {
  const { clock } = ports;
  if (clock !== undefined) {
    watchRenderer({ ports: { ...ports, clock }, ...lead });
    startTaskbarProgress({ window: lead.owner.window, api: ports.api, clock });
  }
  return startWindowZoom({
    window: lead.owner.window,
    files: ports.files,
    log: ports.log,
    dataDir: config.dataDir,
  });
};

/** What the page can ask of the shell and what the window runs: the bridge (the data folder, the questions, the zoom, the capture guard), the window's own controls, the saves and the end of the session. */
const serveWindow = (
  ports: ShellPorts,
  config: ShellConfig,
  served: {
    readonly trusted: ReturnType<typeof pageOrigins>;
    readonly owner: WindowOwner;
    readonly zoom: WindowZoom;
    readonly look: ShellLook;
    readonly capture: LateCaptureGuard;
    readonly quit: Quit;
    readonly watch: ServerWatch;
    readonly saves: SaveTally;
  },
): void => {
  const { trusted, owner, zoom, look, capture, quit, watch, saves } = served;
  // The bridge answers the page only now: the data folder's switch hands itself to the quit machine.
  const folder = createDataFolderBridge({
    ports,
    config,
    pointer: config.pointer,
    quit,
    watch,
    saves,
  });
  // The synchronous channels were registered before the window existed; the guard they call now has its window.
  capture.bind(startCaptureGuard({ window: owner.window, log: ports.log }));
  registerChannelHandlers(ports, trusted, folder, { questions: owner, zoom, look });
  registerWindowHandlers(ports.ipc, owner.window, trusted);
  // Windows asks whether the session may end: the server is stopped with it, and the watch must not answer that with a start.
  // A vetoed logoff leaves the watch paused until the tray's restart resumes it.
  owner.window.onQuerySessionEnd(() => {
    watch.pause();
    quit.sessionEnding();
  });
  watchDownloads(owner.window, ports.saved, ports.log, saves);
  // «Оновити» (the studio's act) hands the studio over for the installer: this stops it and runs the installer
  watchUpdateHandOver({ ports, config, quit, watch });
};

/** The quit's way to tell the user that something of ours still runs: a page in the window with «Спробувати ще» and «Вийти все одно». */
const leftoverReport = (owner: WindowOwner): LeftoverReport => ({
  show: (left) =>
    new Promise((resolve) => {
      owner.raise();
      void owner.showPage(leftoverPage(left), {
        retry: () => {
          resolve('retry');
        },
        quit: () => {
          resolve('exit');
        },
      });
    }),
  raise: () => {
    owner.raise();
  },
});

/** The user's orderly quit with the question it asks (the busy warning) and the page it shows when something did not stop. */
const leadQuit = (
  ports: ShellPorts,
  config: ShellConfig,
  window: { readonly owner: WindowOwner; readonly saves: SaveTally },
): { readonly confirm: ConfirmStop; readonly quit: Quit } => {
  const confirm = stopConfirmer({ api: ports.api, ask: window.owner.ask, saves: window.saves });
  const withReport = { ...ports, report: leftoverReport(window.owner) };
  return { confirm, quit: installQuit(withReport, config, QUIT_STOPS_SERVER, confirm) };
};

/** A studio that moves its port while it runs rewrites its run record: the guards, the probe and the API client take the new port from it. */
const followStudioPort = (ports: ShellPorts, endpoint: StudioEndpoint): PortFollow =>
  createPortFollow({
    record: ports.record,
    current: () => endpoint.port(),
    take: (next) => {
      endpoint.set(next);
    },
    log: ports.log,
  });

/**
 * The window's look, and the bridge's synchronous calls that answer from it. They are registered before the first window exists: a
 * page's preload asks for the look the moment it loads, and Electron holds a call with no listener for 30 seconds.
 */
const startLookAndSyncCalls = async (
  ports: ShellPorts,
  config: ShellConfig,
  trusted: ReturnType<typeof pageOrigins>,
): Promise<{ readonly look: ShellLook; readonly capture: LateCaptureGuard }> => {
  const look = await startShellLook({ ...ports, dataDir: config.dataDir, instance: false });
  const capture = lateCaptureGuard();
  registerSyncHandlers(ports.ipc, trusted, { look, capture });
  return { look, capture };
};

/**
 * Starts the user's shell. Order matters: the four `setPath` calls and the instance lock
 * come before `ready`, the guards before the first page load.
 */
const startLeadShell = async (ports: ShellPorts, given: ShellConfig): Promise<ShellStart> => {
  const { app } = ports;
  // The endpoint is the one owner of the studio's port: the guards, the watch, the tray and the data folder's switch read it.
  const endpoint = given.endpoint ?? createStudioEndpoint(given.port);
  // The config itself, not a copy, when it already carries the endpoint: its `dataDir` moves when the studio switches folders.
  const config: ShellConfig = given.endpoint === undefined ? { ...given, endpoint } : given;
  applyShellPaths(app, shellPaths(config.dataDir));
  // Same tick as the folders (no await before it): no application menu, so no hidden accelerators.
  app.removeApplicationMenu();
  if (!app.requestSingleInstanceLock()) {
    ports.log.info('second-instance', { action: 'quit' });
    app.quit();
    return 'second-instance';
  }
  await app.whenReady();
  const hmr = config.hmr === true;
  ports.log.info('start', { port: config.port, hmr });
  markPhase(ports, config.launchedAt, 'app-ready');

  // The port can change under a running shell (a restart after `network.port` was edited):
  // every guard asks for the origin when it decides.
  const origin = (): string => endpoint.origin();
  // What the guards and the bridge trust: the studio, and with `--hmr` the Vite server too.
  const trusted = pageOrigins(origin, hmr);
  app.setPermissionDecider((permission, url) => decidePermission(permission, url, trusted()));
  // The saves the window runs: a stop of the backend would break them, so the warning counts them with the queue.
  const saves = createSaveTally();
  const follow = followStudioPort(ports, endpoint);
  const { look, capture } = await startLookAndSyncCalls(ports, config, trusted);
  const lead = createLeadStart({
    ports,
    config,
    trusted,
    origin,
    saves,
    look,
    moved: () => follow.moved(),
  });
  const started = await lead.run();
  if (started.kind === 'failed') return 'failed';
  const { owner, handoff } = started;
  endpoint.set(started.port);
  // From here on every way out is the orderly quit; closing the window only hides it to the tray.
  const { confirm, quit } = leadQuit(ports, config, { owner, saves });
  lead.armQuit(quit);
  // The studio window follows a backend that died and came back; the guards read the new port at each decision.
  // A tray restart that already loaded the studio leaves the window as it is.
  const watch = watchBackend(ports, {
    config,
    owner,
    quit,
    confirm,
    // The port is the endpoint's, which a guard's followed move may have changed since the watch last looked.
    onRecovered: () => {
      if (owner.showing() !== 'studio') void owner.loadStudio();
    },
    follow,
    // The window still shows the studio on the port it left: it loads the studio from the new one.
    onMoved: () => {
      if (owner.showing() === 'studio') void owner.loadStudio();
    },
  });
  const zoom = await keepWindowAlive(ports, config, { owner, quit });
  await startLeadAgent(ports, config, { window: owner.window, quit, origin });
  installTray({
    ports,
    watch,
    config,
    currentPort: () => endpoint.port(),
    // The tray's «Відкрити памʼять» passes `memory=1`: the window loads that route (the SPA opens the popover on it).
    openStudio: (query) => {
      owner.raise();
      if (query !== undefined) void owner.loadStudio({ query });
    },
    onPortChange: (next) => {
      // The guards read the new origin at each decision; the tray loads the studio from it.
      endpoint.set(next);
    },
    quit,
    owner,
    confirm,
  });
  serveWindow(ports, config, { trusted, owner, zoom, look, capture, quit, watch, saves });
  await owner.loadStudio({ handoff });
  markPhase(ports, config.launchedAt, 'studio-shown');
  // The studio counts this process and its children as its own RAM. It is written once the studio is up: the look at the process
  // blocks the main thread for most of a second, which the first paint must not wait for. A record that fails to write costs a
  // figure, never the window.
  ports.shellRecord?.write().catch((error: unknown) => {
    ports.log.warn('shell-record-write-failed', { reason: errorText(error) });
  });
  return 'started';
};
