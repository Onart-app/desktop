import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { problemFile } from './agent-start.ts';
import { AGENT_ARGUMENT, BRIDGE_CHANNELS } from './bridge.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, healthOf } from './testing/fakes.ts';
import { fakeInstanceShell, onlyStart, onlyWindow } from './testing/fakes-instance.ts';
import { fakeLoginItem, settle, statusOf } from './testing/fakes-tray.ts';

import type { InstanceArgs } from './instance-args.ts';
import type { ShellConfig } from './shell.ts';

const DATA = join('E:\\', 'scratch', 'instance', 'data');
const TOKEN = 'a'.repeat(64);
const ORIGIN = 'http://127.0.0.1:9271';
const MINUTE = 60_000;

const INSTANCE: InstanceArgs = {
  name: 'try-1',
  scale: 1,
  width: 1440,
  height: 900,
  browser: false,
  idleMin: 30,
};

const config = (overrides: Partial<ShellConfig> = {}): ShellConfig => ({
  dataDir: DATA,
  port: 9271,
  explicitPort: true,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
  acceptDevBuild: true,
  instance: INSTANCE,
  agent: { port: 9261, token: TOKEN },
  ...overrides,
});

describe('startShell as an app instance', () => {
  it('sets Electron’s folders and the Chromium switches before ready, with one combined disable-features', async () => {
    const { ports, app } = fakeInstanceShell();
    expect(await startShell(ports, config({ instance: { ...INSTANCE, scale: 2 } }))).toBe(
      'started',
    );

    expect(app.log).toEqual([
      'setPath:userData',
      'setPath:sessionData',
      'setPath:crashDumps',
      'setPath:logs',
      'switch:disable-gpu',
      'switch:force-device-scale-factor',
      'switch:disable-features',
      'removeMenu',
      'lock',
      'ready',
    ]);
    expect(app.switches).toEqual([
      { name: 'disable-gpu', value: undefined },
      { name: 'force-device-scale-factor', value: '2' },
      { name: 'disable-features', value: 'CalculateNativeWinOcclusion' },
    ]);
    for (const path of app.paths.values()) expect(path.startsWith(DATA)).toBe(true);
  });

  it('sets the folders and the switches before it first yields', async () => {
    // A switch or folder set after the main script yields is too late for Chromium (software painting
    // and the occlusion switch would not hold).
    const { ports, app } = fakeInstanceShell();
    const started = startShell(ports, config());
    expect(app.log.slice(0, 9)).toEqual([
      'setPath:userData',
      'setPath:sessionData',
      'setPath:crashDumps',
      'setPath:logs',
      'switch:disable-gpu',
      'switch:force-device-scale-factor',
      'switch:disable-features',
      'removeMenu',
      'lock',
    ]);
    expect(await started).toBe('started');
  });

  it('is attach-only: it never calls the launcher and opens no window but its own', async () => {
    const { ports, launcher, windows, health } = fakeInstanceShell();
    expect(await startShell(ports, config())).toBe('started');
    expect(launcher.runs).toEqual([]);
    expect(windows.created).toHaveLength(1);
    expect(health.checks).toBeGreaterThan(0);
  });

  it('waits for the world, then attaches', async () => {
    const { ports, health, clock, launcher } = fakeInstanceShell();
    health.answer = undefined;
    const started = startShell(ports, config());
    await settle();
    expect(health.checks).toBeGreaterThan(0);
    health.answer = healthOf();
    clock.advance(1000);
    expect(await started).toBe('started');
    expect(launcher.runs).toEqual([]);
  });

  it('stops with exit 1 and its reason on file when no studio answers in 30 s, with no window and no launcher', async () => {
    const { ports, health, launcher, app, windows, files } = fakeInstanceShell();
    health.answer = undefined;
    expect(await startShell(ports, config())).toBe('failed');
    expect(app.exits).toEqual([1]);
    expect(launcher.runs).toEqual([]);
    expect(windows.created).toEqual([]);
    expect(files.texts.get(problemFile(DATA))).toContain('within 30 s');
  });

  it('stops with a mismatch of builds, and accepts the world’s dev build only on the dev layout', async () => {
    const first = fakeInstanceShell();
    first.health.answer = healthOf('dev');
    expect(await startShell(first.ports, config())).toBe('started');

    const second = fakeInstanceShell();
    second.health.answer = healthOf('dev');
    expect(await startShell(second.ports, config({ acceptDevBuild: false }))).toBe('failed');
    expect(second.app.exits).toEqual([1]);
    expect(second.files.texts.get(problemFile(DATA))).toContain('build-mismatch');
  });

  it('creates the window hidden, off screen, without a taskbar button, and shows it without focus', async () => {
    const { ports, windows } = fakeInstanceShell();
    await startShell(ports, config());
    const window = onlyWindow(windows);
    expect(windows.created).toHaveLength(1);
    expect(window.options).toMatchObject({
      show: false,
      skipTaskbar: true,
      useContentSize: true,
      frameless: true,
      x: 1920,
      y: 0,
      width: 1440,
      height: 900,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    expect(window.calls).toEqual(['showInactive', 'loadURL']);
    expect(window.loaded).toEqual([ORIGIN]);
    expect(window.calls).not.toContain('focus');
    expect(window.calls).not.toContain('show');
  });

  it('keeps the guards: an outside navigation is cancelled and the permissions are denied', async () => {
    const { ports, windows, app } = fakeInstanceShell();
    await startShell(ports, config());
    expect(onlyWindow(windows).navigateTo('https://example.com/')).toBe(true);
    expect(app.decide?.('media', `${ORIGIN}/`)).toBe(false);
  });

  it('never opens the user’s browser: an outside link or a new window is only logged', async () => {
    const { ports, windows, app, log } = fakeInstanceShell();
    await startShell(ports, config());
    const window = onlyWindow(windows);
    expect(window.navigateTo('https://example.com/a')).toBe(true);
    expect(window.windowOpen('https://example.com/b')).toEqual({ action: 'deny' });
    await settle();
    expect(app.opened).toEqual([]);
    expect(
      log.lines.filter((line) => line.msg === 'external-link-ignored').map((l) => l.fields),
    ).toEqual([{ url: 'https://example.com/a' }, { url: 'https://example.com/b' }]);
  });

  it('reports its data folder to the page, pinned: it cannot be changed', async () => {
    const { ports, ipc } = fakeInstanceShell();
    await startShell(ports, config());
    expect(await ipc.invoke(BRIDGE_CHANNELS.getDataFolder, `${ORIGIN}/app/`)).toEqual({
      path: DATA,
      changeable: false,
      root: null,
    });
    expect(await ipc.invoke(BRIDGE_CHANNELS.setDataFolder, `${ORIGIN}/app/`, 'F:\\Art')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
  });

  it('places the window past the virtual screen of several displays and clamps a size to the display next to it', async () => {
    const { ports, screen, windows, agent } = fakeInstanceShell();
    screen.displaysNow = [
      { x: -1280, y: 100, width: 1280, height: 1024 },
      { x: 0, y: 0, width: 1920, height: 1080 },
      { x: 1920, y: 200, width: 1280, height: 720 },
    ];
    await startShell(ports, config());
    expect(onlyWindow(windows).options).toMatchObject({
      x: 3200,
      y: 200,
      width: 1280,
      height: 720,
    });
    // The window cannot be that large: the API is told to emulate the size asked for.
    expect(onlyStart(agent).emulate).toEqual({ width: 1440, height: 900 });
  });

  it('asks for no emulation when the size fits the display', async () => {
    const { ports, agent } = fakeInstanceShell();
    await startShell(ports, config({ instance: { ...INSTANCE, width: 1024, height: 768 } }));
    expect(onlyStart(agent)).not.toHaveProperty('emulate');
  });

  it('creates no tray, however the instance leaves', async () => {
    const { ports, tray, windows, app } = fakeInstanceShell();
    await startShell(ports, config());
    onlyWindow(windows).userClose();
    await settle();
    expect(app.exits).toEqual([0]);
    expect(tray.tooltip).toBeUndefined();
    expect(tray.menus).toEqual([]);
    expect(tray.disposed).toBe(false);
  });

  it('has no login item, even when the shell is given one', async () => {
    const fake = fakeInstanceShell();
    const loginItem = fakeLoginItem();
    const ports = { ...fake.ports, loginItem };
    await startShell(ports, config());
    expect(await fake.ipc.invoke(BRIDGE_CHANNELS.getAutostart, `${ORIGIN}/`)).toEqual({
      available: false,
      enabled: false,
    });
    expect(await fake.ipc.invoke(BRIDGE_CHANNELS.setAutostart, `${ORIGIN}/`, true)).not.toEqual({
      available: true,
      enabled: true,
    });
    expect(loginItem.enabled).toBe(false);
  });

  it('has no data-folder pointer: the bridge cannot change the folder', async () => {
    const fake = fakeInstanceShell();
    await startShell(fake.ports, config({ pointer: 'E:\\x\\onart-data.json' }));
    expect(await fake.ipc.invoke(BRIDGE_CHANNELS.setDataFolder, `${ORIGIN}/`, 'E:\\other')).toEqual(
      { ok: false, reason: 'unavailable' },
    );
    expect(
      fake.files.log.filter((entry) => entry.startsWith('write:') && !entry.endsWith('look.json')),
    ).toEqual([]);
  });

  it('closing the window is quitting: it leaves, the API stops, and the studio is left running', async () => {
    const { ports, windows, app, agent, launcher, api } = fakeInstanceShell();
    // A job runs in the test world: the user’s quit would ask first, an instance’s never does.
    api.statusAnswer = statusOf({ running: 'job_a' });
    await startShell(ports, config());
    expect(onlyWindow(windows).userClose()).toBe(true);
    await settle();
    expect(agent.stops).toBe(1);
    expect(app.exits).toEqual([0]);
    expect(launcher.runs).toEqual([]);
    expect(onlyWindow(windows).loaded).toHaveLength(1);
  });

  it('an orderly quit from outside (before-quit) leaves the studio running too', async () => {
    const { ports, app, launcher } = fakeInstanceShell();
    await startShell(ports, config());
    expect(app.beforeQuit()).toBe(true);
    await settle();
    expect(app.exits).toEqual([0]);
    expect(launcher.runs).toEqual([]);
  });

  it('a logoff does not run the launcher either', async () => {
    const { ports, windows, launcher } = fakeInstanceShell();
    await startShell(ports, config());
    onlyWindow(windows).querySessionEnd();
    await settle();
    expect(launcher.runs).toEqual([]);
  });

  it('does not raise the off-screen window when a second shell starts', async () => {
    const { ports, windows, app } = fakeInstanceShell();
    await startShell(ports, config());
    const window = onlyWindow(windows);
    window.calls.splice(0);
    app.startSecondInstance();
    expect(window.calls).toEqual([]);
  });

  it('quits without a window when another shell holds the instance lock', async () => {
    const { ports, app, windows } = fakeInstanceShell();
    app.lockAvailable = false;
    expect(await startShell(ports, config())).toBe('second-instance');
    expect(app.quitCalls).toBe(1);
    expect(windows.created).toEqual([]);
  });

  it('refuses to start without the clock and the screen ports', async () => {
    const { ports } = fakeInstanceShell();
    await expect(startShell({ ...ports, clock: undefined }, config())).rejects.toThrow(/clock/);
    await expect(startShell({ ...ports, screen: undefined }, config())).rejects.toThrow(/screen/);
  });
});

describe('startShell as an instance: the web page', () => {
  it('starts no OS drag: the bridge answers failed and Electron is never asked (its modal loop would hold the instance)', async () => {
    const { ports, ipc, api } = fakeInstanceShell();
    api.framePaths.set('frm_0123456789', 'E:\\Gallery\\a.png');
    await startShell(ports, config());
    expect(await ipc.invoke(BRIDGE_CHANNELS.startDrag, `${ORIGIN}/`, ['frm_0123456789'])).toEqual({
      ok: false,
      reason: 'failed',
    });
    expect(ipc.drags).toEqual([]);
  });

  it('gives the window the preload and the bridge', async () => {
    const { ports, windows, ipc } = fakeInstanceShell();
    await startShell(ports, config());
    expect(onlyWindow(windows).options.webPreferences.preload).toBe(config().preloadPath);
    expect(ipc.channels()).toEqual(Object.values(BRIDGE_CHANNELS).sort());
  });

  it('tells the preload the API runs, unless --browser (no preload to tell) or no API', async () => {
    const on = fakeInstanceShell();
    await startShell(on.ports, config());
    expect(onlyWindow(on.windows).options.webPreferences.additionalArguments).toEqual([
      AGENT_ARGUMENT,
    ]);
    const browser = fakeInstanceShell();
    await startShell(browser.ports, config({ instance: { ...INSTANCE, browser: true } }));
    expect(onlyWindow(browser.windows).options.webPreferences).not.toHaveProperty(
      'additionalArguments',
    );
    const off = fakeInstanceShell();
    await startShell({ ...off.ports, agent: undefined }, config());
    expect(onlyWindow(off.windows).options.webPreferences).not.toHaveProperty(
      'additionalArguments',
    );
  });

  it('--browser withholds the preload and the bridge, and keeps the hardening', async () => {
    const { ports, windows, ipc } = fakeInstanceShell();
    await startShell(ports, config({ instance: { ...INSTANCE, browser: true } }));
    const preferences = onlyWindow(windows).options.webPreferences;
    expect(preferences).not.toHaveProperty('preload');
    expect(preferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    });
    expect(ipc.channels()).toEqual([]);
  });
});

describe('startShell as an instance: the agent API', () => {
  it('starts the API for the window as an agent-tier instance of its slot, with the token the broker gave', async () => {
    const { ports, agent, windows } = fakeInstanceShell();
    await startShell(ports, config());
    expect(agent.started).toHaveLength(1);
    expect(onlyStart(agent)).toMatchObject({
      port: 9261,
      tier: 'agent',
      name: 'try-1',
      slot: 1,
      dataDir: DATA,
      build: FAKE_BUILD_ID,
      token: TOKEN,
    });
    expect(onlyStart(agent).window).toBe(onlyWindow(windows));
    expect(onlyStart(agent).studioUrl()).toBe(ORIGIN);
    expect(onlyStart(agent)).not.toHaveProperty('ownerToken');
  });

  it('the API’s /quit leaves the instance without stopping the studio', async () => {
    const { ports, agent, app, launcher } = fakeInstanceShell();
    await startShell(ports, config());
    onlyStart(agent).quit();
    await settle();
    expect(agent.stops).toBe(1);
    expect(app.exits).toEqual([0]);
    expect(launcher.runs).toEqual([]);
  });

  it('runs without the API when the shell has no host for it (the release shell has none)', async () => {
    const { ports } = fakeInstanceShell();
    expect(await startShell({ ...ports, agent: undefined }, config())).toBe('started');
  });

  it('stops with exit 1 and the reason on file when the API cannot start', async () => {
    const { ports, agent, app, files } = fakeInstanceShell();
    agent.failWith = 'port 9261 is in use';
    expect(await startShell(ports, config())).toBe('failed');
    expect(app.exits).toEqual([1]);
    expect(files.texts.get(problemFile(DATA))).toContain('port 9261 is in use');
  });

  it('an instance with no token stops: nothing could drive it', async () => {
    const { ports, app, files } = fakeInstanceShell();
    expect(await startShell(ports, config({ agent: { port: 9261 } }))).toBe('failed');
    expect(app.exits).toEqual([1]);
    expect(files.texts.get(problemFile(DATA))).toContain('token');
  });
});

describe('startShell as an instance: the idle quit', () => {
  it('leaves by itself after --idle-min without a request', async () => {
    const { ports, clock, app, agent, launcher } = fakeInstanceShell();
    await startShell(ports, config({ instance: { ...INSTANCE, idleMin: 30 } }));
    clock.advance(29 * MINUTE);
    await settle();
    expect(app.exits).toEqual([]);
    clock.advance(2 * MINUTE);
    await settle();
    expect(app.exits).toEqual([0]);
    expect(agent.stops).toBe(1);
    expect(launcher.runs).toEqual([]);
  });

  it('a request puts the quit off by the whole idle time', async () => {
    const { ports, clock, app, agent } = fakeInstanceShell();
    await startShell(ports, config({ instance: { ...INSTANCE, idleMin: 10 } }));
    clock.advance(9 * MINUTE);
    agent.lastRequest = clock.now();
    clock.advance(9 * MINUTE);
    await settle();
    expect(app.exits).toEqual([]);
    clock.advance(2 * MINUTE);
    await settle();
    expect(app.exits).toEqual([0]);
  });

  it('does not run after the instance has left', async () => {
    const { ports, clock, app, windows } = fakeInstanceShell();
    await startShell(ports, config({ instance: { ...INSTANCE, idleMin: 1 } }));
    onlyWindow(windows).userClose();
    await settle();
    clock.advance(10 * MINUTE);
    await settle();
    expect(app.exits).toEqual([0]);
  });
});
