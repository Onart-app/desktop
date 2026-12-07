import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS } from './bridge.ts';
import { actionUrl } from './shell-page.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, failedStdout, fakeShell, healthOf } from './testing/fakes.ts';
import { settleFully as flush } from './testing/fakes-tray.ts';
import { lastPageOf as pageOf } from './testing/fakes-window.ts';

const CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
};
const ORIGIN = 'http://127.0.0.1:9301';
const RUNNING = `${JSON.stringify({ state: 'running', action: 'started', pid: 1 })}\n`;

describe('startShell: a start that does not come up', () => {
  /** A down studio whose `up` fails because a foreign program holds the port. */
  const portHeld = () => {
    const fake = fakeShell();
    fake.health.answer = undefined;
    fake.launcher.answer = {
      exitCode: 1,
      stdout: failedStdout('CONFLICT', 'held', {
        reason: 'port-held',
        port: 9301,
        pid: 900,
        exePath: 'C:\\Other\\app.exe',
      }),
      stderr: '',
      timedOut: false,
    };
    return fake;
  };

  it('says why on a page in the same window, with the way on, and opens no bridge', async () => {
    const { ports, windows, ipc } = portHeld();
    const started = startShell(ports, CONFIG);
    await flush();
    // one window: the start page, then the page that says why
    expect(windows.created).toHaveLength(1);
    const window = windows.created[0];
    expect(window?.loaded).toHaveLength(2);
    const page = pageOf(window);
    expect(page).toContain('app.exe');
    for (const action of ['retry', 'log', 'quit'] as const) {
      expect(page).toContain(actionUrl(action));
    }
    // only the two synchronous calls have a handler, and they answer the studio's pages alone
    expect(ipc.channels()).toEqual([BRIDGE_CHANNELS.captureGuard, BRIDGE_CHANNELS.lookSync]);
    window?.navigateTo(actionUrl('quit'));
    expect(await started).toBe('failed');
  });

  it('«Спробувати знову» starts again in the same window, and the studio loads once the port is free', async () => {
    const { ports, windows, launcher, health } = portHeld();
    const started = startShell(ports, CONFIG);
    await flush();
    launcher.answer = { exitCode: 0, stdout: RUNNING, stderr: '', timedOut: false };
    launcher.onRun = () => {
      health.answer = healthOf();
    };
    windows.created[0]?.navigateTo(actionUrl('retry'));
    expect(await started).toBe('started');
    expect(launcher.runs.map((run) => run.command)).toEqual(['up', 'up']);
    expect(windows.created).toHaveLength(1);
    expect(windows.created[0]?.loaded.at(-1)).toBe(`${ORIGIN}/app/?intro=played`);
  });

  it('«Відкрити журнал» opens the server’s log and leaves the page as it is', async () => {
    const { ports, windows, app } = portHeld();
    const started = startShell(ports, CONFIG);
    await flush();
    const before = windows.created[0]?.loaded.length;
    windows.created[0]?.navigateTo(actionUrl('log'));
    await flush();
    expect(app.openedPaths).toEqual([join(CONFIG.dataDir, 'logs', 'server-console.log')]);
    expect(windows.created[0]?.loaded).toHaveLength(before ?? -1);
    windows.created[0]?.navigateTo(actionUrl('quit'));
    await started;
  });

  it('«Вийти» leaves the app, and so does closing the window on that page', async () => {
    const button = portHeld();
    const first = startShell(button.ports, CONFIG);
    await flush();
    button.windows.created[0]?.navigateTo(actionUrl('quit'));
    expect(await first).toBe('failed');
    expect(button.app.quitCalls).toBe(1);

    const closed = portHeld();
    const second = startShell(closed.ports, CONFIG);
    await flush();
    closed.windows.created[0]?.userClose();
    expect(await second).toBe('failed');
    expect(closed.app.quitCalls).toBe(1);
  });

  it('shows a mismatch of builds on a page of the one window when the studio was already running, and restarts the backend from it', async () => {
    const { ports, health, windows, launcher } = fakeShell();
    health.answer = healthOf('0.0.0+older');
    const started = startShell(ports, CONFIG);
    await flush();

    expect(launcher.runs).toEqual([]);
    expect(windows.created).toHaveLength(1);
    expect(windows.created[0]?.loaded).toHaveLength(1);
    const page = pageOf(windows.created[0]);
    expect(page).toContain('0.0.0+older');
    expect(page).toContain(FAKE_BUILD_ID);
    expect(page).toContain(actionUrl('restart-backend'));
    expect(page).not.toContain(actionUrl('retry'));

    // `down` ends the old server, `up` brings one of this build
    launcher.onRun = () => {
      health.answer = launcher.runs.at(-1)?.command === 'down' ? undefined : healthOf();
    };
    windows.created[0]?.navigateTo(actionUrl('restart-backend'));
    expect(await started).toBe('started');
    expect(launcher.runs.map((run) => run.command)).toEqual(['down', 'up']);
    expect(windows.created).toHaveLength(1);
  });

  it('opens the window on the repo’s own `dev` studio only when the config says it is a dev shell', async () => {
    const dev = fakeShell();
    dev.health.answer = healthOf('dev');
    expect(await startShell(dev.ports, { ...CONFIG, buildId: 'dev', acceptDevBuild: true })).toBe(
      'started',
    );
    expect(dev.launcher.runs).toEqual([]);
    expect(dev.windows.created[0]?.loaded).toEqual([ORIGIN]);

    const packaged = fakeShell();
    packaged.health.answer = healthOf('dev');
    const refused = startShell(packaged.ports, CONFIG);
    await flush();
    expect(pageOf(packaged.windows.created[0])).toContain(FAKE_BUILD_ID);
    expect(packaged.windows.created[0]?.loaded).toHaveLength(1);
    packaged.windows.created[0]?.navigateTo(actionUrl('quit'));
    expect(await refused).toBe('failed');
  });

  it('closing the start window leaves the shell', async () => {
    const leaving = fakeShell();
    leaving.health.answer = undefined;
    leaving.launcher.onRun = () => {
      // closing the window during the start quits the app; it never hides to the tray
      expect(leaving.windows.created[0]?.userClose()).toBe(false);
      leaving.health.answer = healthOf();
    };
    expect(await startShell(leaving.ports, CONFIG)).toBe('failed');
    expect(leaving.app.quitCalls).toBe(1);
    expect(leaving.windows.created[0]?.hidden).toBe(false);
    expect(leaving.windows.created[0]?.loaded).toHaveLength(1);
    expect(leaving.tray.tooltip).toBeUndefined();
  });

  it('raises the start window when a second instance starts during the start, and again on the page that says why it failed', async () => {
    const { ports, app, launcher, health, windows } = fakeShell();
    health.answer = undefined;
    launcher.onRun = () => {
      windows.created[0]?.calls.splice(0);
      app.startSecondInstance();
      expect(windows.created[0]?.calls).toEqual(['show', 'focus']);
    };
    launcher.answer = { exitCode: 1, stdout: '', stderr: 'boom', timedOut: false };
    const started = startShell(ports, CONFIG);
    await flush();
    windows.created[0]?.calls.splice(0);
    app.startSecondInstance();
    expect(windows.created[0]?.calls).toEqual(['show', 'focus']);
    windows.created[0]?.navigateTo(actionUrl('quit'));
    expect(await started).toBe('failed');
    expect(windows.created).toHaveLength(1);
  });
});
