import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { AGENT_ARGUMENT, BRIDGE_CHANNELS } from './bridge.ts';
import { WATCH_POLL_MS } from './server-watch.ts';
import { actionUrl } from './shell-page.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, fakeShell, healthOf } from './testing/fakes.ts';
import { fakeAgentHost, onlyStart, onlyWindow } from './testing/fakes-instance.ts';
import { settle, settleFully as flush } from './testing/fakes-tray.ts';
import { WINDOW_MIN_WIDTH } from './least-width.ts';
import { words } from './speech.ts';
import { WINDOW_BACKGROUND } from './window-controls.ts';

import type { WindowOptions } from './ports.ts';

const CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
};
const ORIGIN = 'http://127.0.0.1:9301';

describe('startShell', () => {
  it('sets the paths and takes the lock before ready, then opens the guarded studio window', async () => {
    const { ports, app, windows } = fakeShell();
    expect(await startShell(ports, CONFIG)).toBe('started');
    expect(app.log).toEqual([
      'setPath:userData',
      'setPath:sessionData',
      'setPath:crashDumps',
      'setPath:logs',
      'removeMenu',
      'lock',
      'ready',
    ]);
    for (const path of app.paths.values()) expect(path.startsWith(CONFIG.dataDir)).toBe(true);
    expect(windows.created).toHaveLength(1);
    const window = windows.created[0];
    expect(window?.loaded).toEqual([ORIGIN]);
    expect(window?.options.webPreferences).toMatchObject({
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      preload: CONFIG.preloadPath,
    });
    // The guard is on before the page loads: an outside navigation is cancelled.
    expect(window?.navigateTo('https://example.com/')).toBe(true);
    expect(app.opened).toEqual(['https://example.com/']);
  });

  it('sets the paths, drops the application menu and takes the lock before it first yields', async () => {
    // Chromium fixes its profile folder once the main script yields: a folder set after an `await`
    // is ignored and Electron writes `%APPDATA%\\<name>` instead.
    const { ports, app } = fakeShell();
    const started = startShell(ports, CONFIG);
    expect(app.log.slice(0, 6)).toEqual([
      'setPath:userData',
      'setPath:sessionData',
      'setPath:crashDumps',
      'setPath:logs',
      'removeMenu',
      'lock',
    ]);
    expect(await started).toBe('started');
  });

  it('records itself for the studio’s RAM figures once the window is up, and goes on when the record cannot be written', async () => {
    const { ports, shellRecord } = fakeShell();
    await startShell(ports, CONFIG);
    expect(shellRecord.calls).toEqual(['write']);

    const refused = fakeShell();
    const write = (): Promise<void> => Promise.reject(new Error('EPERM'));
    const failing = { ...refused.ports, shellRecord: { write, clear: () => Promise.resolve() } };
    expect(await startShell(failing, CONFIG)).toBe('started');
    await flush();
    expect(refused.log.messages()).toContain('shell-record-write-failed');
  });

  it('denies permissions by default', async () => {
    const { ports, app } = fakeShell();
    await startShell(ports, CONFIG);
    expect(app.decide?.('media', `${ORIGIN}/`)).toBe(false);
    expect(app.decide?.('clipboard-sanitized-write', 'https://example.com/')).toBe(false);
    expect(app.decide?.('clipboard-sanitized-write', `${ORIGIN}/`)).toBe(true);
  });

  it('registers the bridge channels, answering only the studio page', async () => {
    const { ports, ipc, api, app } = fakeShell();
    api.framePaths.set('frm_0123456789', 'E:\\Gallery\\a.png');
    await startShell(ports, CONFIG);
    expect(ipc.channels()).toEqual(Object.values(BRIDGE_CHANNELS).sort());
    expect(await ipc.invoke(BRIDGE_CHANNELS.reveal, `${ORIGIN}/`, 'frm_0123456789')).toEqual({
      ok: true,
    });
    expect(app.revealed).toEqual(['E:\\Gallery\\a.png']);
    expect(
      await ipc.invoke(BRIDGE_CHANNELS.reveal, 'https://example.com/', 'frm_0123456789'),
    ).toEqual({ ok: false, reason: 'forbidden' });
    expect(app.revealed).toHaveLength(1);
  });

  it('quits without a window when another instance holds the lock', async () => {
    const { ports, app, windows, ipc } = fakeShell();
    app.lockAvailable = false;
    expect(await startShell(ports, CONFIG)).toBe('second-instance');
    expect(app.quitCalls).toBe(1);
    expect(app.log).not.toContain('ready');
    expect(windows.created).toEqual([]);
    expect(ipc.channels()).toEqual([]);
  });

  it('raises the window when a second instance starts, also from minimized', async () => {
    const { ports, app, windows } = fakeShell();
    await startShell(ports, CONFIG);
    const window = windows.created[0];
    if (window === undefined) throw new Error('no window');
    window.calls.length = 0;
    window.minimized = true;
    app.startSecondInstance();
    expect(window.calls).toEqual(['restore', 'show', 'focus']);
    window.calls.length = 0;
    app.startSecondInstance();
    expect(window.calls).toEqual(['show', 'focus']);
  });

  it('attaches to a running studio: no launcher, the studio window at once', async () => {
    const { ports, launcher, windows } = fakeShell();
    expect(await startShell(ports, CONFIG)).toBe('started');
    expect(launcher.runs).toEqual([]);
    expect(windows.created).toHaveLength(1);
    expect(windows.created[0]?.loaded).toEqual([ORIGIN]);
  });

  it('a studio page that does not load is logged, and the shell still stands: the tray is up and the watch keeps asking', async () => {
    const { ports, windows, tray, health, clock, log } = fakeShell();
    windows.failLoads.push(ORIGIN);
    expect(await startShell(ports, CONFIG)).toBe('started');
    expect(log.messages().filter((message) => message === 'studio-load-failed')).toHaveLength(2);
    expect(tray.tooltip).toBe('Onart');
    const asked = health.checks;
    clock.advance(WATCH_POLL_MS);
    await flush();
    expect(health.checks).toBeGreaterThan(asked);
  });
});

describe('startShell: the server lifecycle', () => {
  it('starts a down studio through the launcher with the studio window already up on its start page, then loads the studio in it', async () => {
    const { ports, launcher, health, windows } = fakeShell();
    health.answer = undefined;
    launcher.onRun = () => {
      // The studio window plays the intro while the launcher works; it has not loaded the studio.
      expect(windows.created).toHaveLength(1);
      expect(windows.created[0]?.loaded).toHaveLength(1);
      expect(windows.created[0]?.loaded[0]).toMatch(/^data:text\/html/);
      health.answer = healthOf();
    };

    expect(await startShell(ports, CONFIG)).toBe('started');

    expect(launcher.runs.map((run) => run.command)).toEqual(['up']);
    expect(windows.created).toHaveLength(1);
    const loaded = windows.created[0]?.loaded ?? [];
    expect(loaded).toHaveLength(2);
    expect(decodeURIComponent(loaded[0] ?? '')).toContain(words().startPage.waitLine);
    expect(loaded[1]).toBe(`${ORIGIN}/app/?intro=played`);
  });

  it('opens the studio window with its usual frameless options before the launcher runs', async () => {
    const { ports, launcher, health, windows } = fakeShell();
    health.answer = undefined;
    let seen: WindowOptions | undefined;
    launcher.onRun = () => {
      seen = windows.created[0]?.options;
      health.answer = healthOf();
    };
    await startShell(ports, CONFIG);
    expect(seen).toMatchObject({
      frameless: true,
      width: 1440,
      height: 900,
      minWidth: WINDOW_MIN_WIDTH,
      minHeight: 480,
      backgroundColor: WINDOW_BACKGROUND,
      webPreferences: { preload: CONFIG.preloadPath, sandbox: true },
    });
  });

  it('does the lifecycle after the lock and ready, so a second instance never touches the launcher', async () => {
    const { ports, app, launcher, health } = fakeShell();
    app.lockAvailable = false;
    health.answer = undefined;
    expect(await startShell(ports, CONFIG)).toBe('second-instance');
    expect(launcher.runs).toEqual([]);
    expect(health.checks).toBe(0);
  });
});

describe('startShell: the tray and the quit', () => {
  it('hides the studio window to the tray when the user closes it, and shows it from the tray', async () => {
    const { ports, windows, tray, app, launcher } = fakeShell();
    await startShell(ports, CONFIG);
    const window = windows.created[0];

    expect(window?.userClose()).toBe(true);
    expect(window?.hidden).toBe(true);
    expect(app.exits).toEqual([]);
    expect(launcher.runs).toEqual([]);

    tray.click();
    expect(window?.hidden).toBe(false);
    expect(window?.calls.slice(-2)).toEqual(['show', 'focus']);
  });

  it('moves the window, the permission origin and the bridge to the new port after a restart', async () => {
    const { ports, windows, tray, app, launcher, health, ipc, api } = fakeShell();
    api.framePaths.set('frm_0123456789', 'E:\\Gallery\\a.png');
    let configured = 9301;
    await startShell(ports, { ...CONFIG, readConfigPort: () => Promise.resolve(configured) });
    configured = 9400;
    launcher.onRun = () => {
      health.answer = launcher.runs.at(-1)?.command === 'down' ? undefined : healthOf();
    };
    launcher.answer = {
      exitCode: 0,
      stdout: `${JSON.stringify({ state: 'running', pid: 1, port: 9400 })}\n`,
      stderr: '',
      timedOut: false,
    };
    tray.rightClick();
    await settle();
    tray.pick('restart-backend');
    await flush();

    // the window shows the start page while the backend restarts, then loads the studio from the new port
    expect(windows.created).toHaveLength(1);
    expect(windows.created[0]?.loaded[0]).toBe(ORIGIN);
    expect(windows.created[0]?.loaded.at(-1)).toBe('http://127.0.0.1:9400');
    expect(app.decide?.('clipboard-sanitized-write', 'http://127.0.0.1:9400/')).toBe(true);
    expect(app.decide?.('clipboard-sanitized-write', `${ORIGIN}/`)).toBe(false);
    expect(
      await ipc.invoke(BRIDGE_CHANNELS.reveal, 'http://127.0.0.1:9400/', 'frm_0123456789'),
    ).toMatchObject({ ok: true });
  });

  it('puts the tray up with the window, not before the studio is up', async () => {
    const attached = fakeShell();
    await startShell(attached.ports, CONFIG);
    expect(attached.tray.tooltip).toBe('Onart');

    const failed = fakeShell();
    failed.health.answer = healthOf('other-build');
    const refused = startShell(failed.ports, CONFIG);
    await flush();
    expect(failed.tray.tooltip).toBeUndefined();
    failed.windows.created[0]?.navigateTo(actionUrl('quit'));
    expect(await refused).toBe('failed');
    // A failed start quits plainly: before-quit is not taken over.
    expect(failed.app.beforeQuit()).toBe(false);
  });

  it('lets the window close for real while the shell is quitting', async () => {
    const { ports, windows, app, launcher } = fakeShell();
    launcher.hold = new Promise<void>(() => undefined);
    await startShell(ports, CONFIG);
    expect(app.beforeQuit()).toBe(true);
    expect(windows.created[0]?.userClose()).toBe(false);
  });

  it('quits in order: before-quit prevented, `down`, then exit', async () => {
    const { ports, app, launcher } = fakeShell();
    await startShell(ports, CONFIG);
    expect(app.beforeQuit()).toBe(true);
    await settle();
    expect(launcher.runs.map((run) => run.command)).toEqual(['down']);
    expect(app.log.at(-1)).toBe('exit');
    expect(app.exits).toEqual([0]);
  });

  it('starts `down` when Windows asks whether the session may end', async () => {
    const { ports, windows, app, launcher } = fakeShell();
    await startShell(ports, CONFIG);
    windows.created[0]?.querySessionEnd();
    await settle();
    expect(launcher.runs.map((run) => run.command)).toEqual(['down']);
    expect(app.exits).toEqual([]);
  });
});

describe('startShell: the agent API on the user’s own window', () => {
  const TOKEN = 'd'.repeat(64);

  it('starts nothing without an agent config, and nothing without a host', async () => {
    const host = fakeAgentHost();
    const first = fakeShell();
    await startShell({ ...first.ports, agent: host }, CONFIG);
    expect(host.started).toEqual([]);
    const second = fakeShell();
    expect(await startShell(second.ports, { ...CONFIG, agent: { port: 9260 } })).toBe('started');
  });

  it('starts it on the studio window as the user, with look routes only (slot 0), a token of its own', async () => {
    const host = fakeAgentHost();
    const { ports, files, windows } = fakeShell();
    await startShell({ ...ports, agent: host }, { ...CONFIG, agent: { port: 9260 } });
    expect(host.started).toHaveLength(1);
    const input = onlyStart(host);
    expect(input).toMatchObject({ port: 9260, tier: 'lead', slot: 0, name: 'lead' });
    expect(input.window).toBe(onlyWindow(windows));
    expect(input.studioUrl()).toBe(ORIGIN);
    const written = [...files.texts.entries()].find(([file]) => file.endsWith('token'));
    expect(written?.[1]).toBe(input.token);
  });

  it('makes its owner token too, beside the token, and starts the API with it', async () => {
    const host = fakeAgentHost();
    const { ports, files } = fakeShell();
    await startShell({ ...ports, agent: host }, { ...CONFIG, agent: { port: 9260 } });
    const owner = [...files.texts.entries()].find(([file]) => file.endsWith('owner-token'));
    expect(owner?.[1]).toMatch(/^[0-9a-f]{64}$/);
    expect(onlyStart(host).ownerToken).toBe(owner?.[1]);
  });

  it('gives the window the preload’s agent flag only when it runs the API', async () => {
    const host = fakeAgentHost();
    const on = fakeShell();
    await startShell({ ...on.ports, agent: host }, { ...CONFIG, agent: { port: 9260 } });
    expect(onlyWindow(on.windows).options.webPreferences.additionalArguments).toEqual([
      AGENT_ARGUMENT,
    ]);
    const noConfig = fakeShell();
    await startShell({ ...noConfig.ports, agent: host }, CONFIG);
    expect(onlyWindow(noConfig.windows).options.webPreferences).not.toHaveProperty(
      'additionalArguments',
    );
    const noHost = fakeShell();
    await startShell(noHost.ports, { ...CONFIG, agent: { port: 9260 } });
    expect(onlyWindow(noHost.windows).options.webPreferences).not.toHaveProperty(
      'additionalArguments',
    );
  });

  it('keeps the tray, the close-to-tray and the studio-stopping quit of the user', async () => {
    const host = fakeAgentHost();
    const { ports, tray, windows, launcher } = fakeShell();
    await startShell({ ...ports, agent: host }, { ...CONFIG, agent: { port: 9260, token: TOKEN } });
    expect(tray.tooltip).toBe('Onart');
    const window = onlyWindow(windows);
    expect(window.userClose()).toBe(true);
    expect(window.hidden).toBe(true);
    expect(launcher.runs).toEqual([]);
  });

  it('a refused start never costs the user his window; the reason is left on file', async () => {
    const host = fakeAgentHost();
    host.failWith = 'port 9260 is in use';
    const { ports, files, windows } = fakeShell();
    expect(await startShell({ ...ports, agent: host }, { ...CONFIG, agent: { port: 9260 } })).toBe(
      'started',
    );
    expect(windows.created[0]?.loaded).toEqual([ORIGIN]);
    const problem = [...files.texts.entries()].find(([file]) => file.endsWith('problem.txt'));
    expect(problem?.[1]).toContain('port 9260 is in use');
  });
});
