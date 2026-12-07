/**
 * The start-up of an app instance: the shell run by an agent's broker over a test
 * world. It is `startShell` with the user-facing parts taken out and the agent-facing ones put in:
 * Chromium switches before `ready` (software painting, one combined `disable-features`, the scale);
 * attach-only (it waits for the world's `/health` and never runs the launcher); no tray, no login item,
 * no pointer, no second-instance raise; the window created hidden, placed just past the virtual
 * screen and shown without focus; the agent API (when the shell has a host); closing the window is
 * quitting, and a quit never stops the studio (the broker owns the world); an idle instance leaves
 * after `--idle-min`. Everything goes through ports, so the tests run on fakes.
 */
import { PRODUCT_NAME } from '@onart/contracts/light';

import { agentArguments, startAgent, writeProblem } from './agent-start.ts';
import { attachStudio } from './attach-only.ts';
import { startCaptureGuard } from './capture-guard.ts';
import { watchDownloads } from './downloads.ts';
import { decidePermission, guardWindow, secureWebPreferences, studioOrigin } from './guards.ts';
import { watchIdle } from './idle-guard.ts';
import { instancePorts, instanceSwitches, instanceWebPreferences, planWindow } from './instance.ts';
import { pinnedDataFolder, registerBridgeHandlers } from './ipc.ts';
import { applyShellPaths, shellPaths } from './paths.ts';
import { installQuit } from './quit.ts';
import { lookBackground, startShellLook } from './look.ts';
import { registerWindowHandlers } from './window-controls.ts';

import type { InstanceArgs } from './instance-args.ts';
import type { WindowPlan } from './instance.ts';
import type { ShellLook } from './look.ts';
import type { AgentHostHandle, ClockPort, ScreenPort, ShellPorts, ShellWindow } from './ports.ts';
import type { Quit } from './quit.ts';
import type { ShellConfig, ShellStart } from './shell.ts';

/** The window's title: the product name and the instance, so the taskbar-less window can be told apart. */
const instanceTitle = (instance: InstanceArgs): string => `${PRODUCT_NAME} (${instance.name})`;

/** Sets every Chromium switch of the instance (one call per name; only valid before `ready`). */
const applySwitches = (ports: ShellPorts, instance: InstanceArgs): void => {
  for (const { name, value } of instanceSwitches(instance)) {
    if (value === undefined) ports.app.appendSwitch(name);
    else ports.app.appendSwitch(name, value);
  }
};

/** Stops the instance with its reason on file and exit code 1 (nothing else of the instance exists yet or matters). */
const abort = async (ports: ShellPorts, config: ShellConfig, why: string): Promise<ShellStart> => {
  await writeProblem(ports.files, config.dataDir, why);
  ports.app.exit(1);
  return 'failed';
};

/** The pieces the instance stops on its way out, set as they come up. */
interface Leaving {
  /** Stops the idle watch and the API, then the orderly quit (which leaves the studio running). */
  readonly leave: () => Promise<void>;
  readonly idle: { stop: () => void };
  readonly api: { handle: AgentHostHandle | undefined };
}

const createLeaving = (quit: Quit): Leaving => {
  const idle = { stop: (): void => undefined };
  const api: { handle: AgentHostHandle | undefined } = { handle: undefined };
  return {
    idle,
    api,
    leave: async () => {
      idle.stop();
      await api.handle?.stop().catch(() => undefined);
      await quit.request();
    },
  };
};

/** The ports an instance cannot start without. */
const requiredPorts = (base: ShellPorts): { clock: ClockPort; screen: ScreenPort } => {
  const { clock, screen } = base;
  if (clock === undefined || screen === undefined) {
    throw new Error('an app instance needs the clock and screen ports');
  }
  return { clock, screen };
};

/** Electron's folders, the switches and the lock, all before `ready`; false when another shell holds the lock. */
const prepare = (ports: ShellPorts, config: ShellConfig, instance: InstanceArgs): boolean => {
  applyShellPaths(ports.app, shellPaths(config.dataDir));
  applySwitches(ports, instance);
  ports.app.removeApplicationMenu();
  return ports.app.requestSingleInstanceLock();
};

/** The hidden, off-screen, taskbar-less window of the instance, guarded like the user's. */
const openWindow = (
  ports: ShellPorts,
  config: ShellConfig,
  instance: InstanceArgs,
  { plan, look }: { readonly plan: WindowPlan; readonly look: ShellLook },
): ShellWindow => {
  const window = ports.windows.create({
    title: instanceTitle(instance),
    width: plan.width,
    height: plan.height,
    x: plan.x,
    y: plan.y,
    show: false,
    skipTaskbar: true,
    // The plan's size is the page's: an agent measures in it (it was 1424 x 835 for 1440 x 900 with the frame and menu).
    useContentSize: true,
    // No system frame, as the user's window; under --browser there is no preload, so no window buttons: it keeps the frame to be moved and closed.
    frameless: !instance.browser,
    backgroundColor: lookBackground(look.dark()),
    webPreferences: {
      ...instanceWebPreferences(secureWebPreferences(config.preloadPath), instance.browser),
      // Under --browser there is no preload to read the flag.
      ...(instance.browser ? {} : agentArguments(ports.agent, config.agent)),
    },
  });
  guardWindow(window, ports.app, () => studioOrigin(config.port));
  return window;
};

/** Everything the later steps of an instance's start-up share. */
interface Run {
  readonly ports: ShellPorts;
  readonly config: ShellConfig;
  readonly instance: InstanceArgs;
  readonly clock: ClockPort;
  /** The instance's look: Ukrainian and dark unless an agent asks for another. */
  readonly look: ShellLook;
  readonly origin: () => string;
  readonly window: ShellWindow;
  readonly plan: WindowPlan;
  readonly leaving: Leaving;
}

/** What the start-up has settled before the window exists. */
type Setup = Pick<Run, 'ports' | 'config' | 'instance' | 'clock' | 'look'>;

/**
 * The window, the quit machine and the close handler, once the studio is found. Quitting an
 * instance never stops the studio: the broker started the world and stops it. Close = quit; the API
 * is stopped first, and a close that is already a quit goes on its way.
 */
const openRun = (setup: Setup, plan: WindowPlan): Run => {
  const { ports, config, instance, clock, look } = setup;
  const origin = (): string => studioOrigin(config.port);
  const window = openWindow(ports, config, instance, { plan, look });
  look.attach(window);
  const quit = installQuit(ports, config, false);
  const leaving = createLeaving(quit);
  window.onClose((prevent) => {
    if (quit.isQuitting()) return;
    prevent();
    void leaving.leave();
  });
  if (!instance.browser) {
    // the guard against screen capture works in an instance as in the app's own window, so it can be checked there
    registerBridgeHandlers(ports, origin, pinnedDataFolder(config.dataDir), {
      look,
      capture: startCaptureGuard({ window, log: ports.log }),
    });
    registerWindowHandlers(ports.ipc, window, origin);
    watchDownloads(window, ports.saved, ports.log);
  }
  return { ports, config, instance, clock, look, origin, window, plan, leaving };
};

/** Starts the API for the run's window; the reason it could not start, or undefined. */
const startApi = async (run: Run): Promise<string | undefined> => {
  const { ports, config, instance, window, plan, leaving } = run;
  const started = await startAgent({
    host: ports.agent,
    files: ports.files,
    agent: config.agent,
    instance,
    dataDir: config.dataDir,
    build: config.buildId,
    window,
    studioUrl: run.origin,
    sessionLives: () => Promise.resolve(false), // the agent's own studio: the session door guards the user's window only
    quit: () => void leaving.leave(),
    emulate: plan.emulate,
    log: ports.log,
  });
  if (started.kind === 'on') {
    leaving.api.handle = started.handle;
    ports.log.info('agent-api-started', { port: config.agent?.port });
  }
  return started.kind === 'failed' ? started.message : undefined;
};

/** Starts the idle quit: the instance leaves after `--idle-min` without an API request. */
const watchRun = (run: Run): void => {
  const { leaving } = run;
  leaving.idle.stop = watchIdle({
    clock: run.clock,
    idleMs: run.instance.idleMin * 60_000,
    lastRequestAt: () => leaving.api.handle?.lastRequestAt() ?? 0,
    onIdle: () => void leaving.leave(),
  });
};

/**
 * Starts the instance on `base`. Rejects when the shell lacks the clock or the screen port (a wiring
 * mistake). `ready` is awaited before the studio is looked for, so Electron's folders (under the data
 * dir) and the switches are all set first.
 */
export const startInstanceShell = async (
  base: ShellPorts,
  config: ShellConfig,
  instance: InstanceArgs,
): Promise<ShellStart> => {
  const { clock, screen } = requiredPorts(base);
  const ports = instancePorts(base);
  if (!prepare(ports, config, instance)) {
    ports.log.info('second-instance', { action: 'quit', instance: instance.name });
    ports.app.quit();
    return 'second-instance';
  }
  await ports.app.whenReady();
  ports.log.info('start', { instance: instance.name, port: config.port });
  ports.app.setPermissionDecider((permission, url) =>
    decidePermission(permission, url, studioOrigin(config.port)),
  );
  const start = await attachStudio({ health: ports.health, clock }, config);
  if (start.kind === 'problem') {
    ports.log.error('studio-attach-failed', { problem: start.problem.kind });
    return abort(ports, config, JSON.stringify(start.problem));
  }

  const look = await startShellLook({ ...ports, dataDir: config.dataDir, instance: true });
  const run = openRun(
    { ports, config, instance, clock, look },
    planWindow(screen.displays(), instance),
  );
  const failure = await startApi(run);
  if (failure !== undefined) {
    ports.log.error('agent-api-start-failed', { reason: failure });
    return abort(ports, config, failure);
  }
  watchRun(run);
  run.window.showInactive();
  await run.window.loadURL(run.origin());
  return 'started';
};
