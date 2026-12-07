import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS } from './bridge.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, fakeShell, healthOf } from './testing/fakes.ts';
import { onlyWindow } from './testing/fakes-instance.ts';
import { settle, settleFully as flush } from './testing/fakes-tray.ts';

const CONFIG = {
  dataDir: join('E:\\', 'scratch', 'data'),
  port: 9301,
  preloadPath: join('E:\\', 'app', 'shell', 'preload.cjs'),
  buildId: FAKE_BUILD_ID,
};
const ORIGIN = 'http://127.0.0.1:9301';

describe('startShell: the hot reload', () => {
  const HMR_ORIGIN = 'http://127.0.0.1:9242';
  const HMR_PAGE = `${HMR_ORIGIN}/app/`;

  it('loads the page from the Vite server and trusts its origin besides the studio’s', async () => {
    const { ports, app, ipc, api, windows } = fakeShell();
    api.framePaths.set('frm_0123456789', 'E:\\Gallery\\a.png');
    expect(await startShell(ports, { ...CONFIG, hmr: true })).toBe('started');
    const window = onlyWindow(windows);
    expect(window.loaded).toEqual([HMR_PAGE]);
    // Navigation, permissions and the bridge accept the two origins and no third.
    expect(window.navigateTo(`${HMR_ORIGIN}/app/#/x`)).toBe(false);
    expect(window.navigateTo(`${ORIGIN}/app/`)).toBe(false);
    expect(window.navigateTo('http://127.0.0.1:9243/')).toBe(true);
    expect(app.decide?.('clipboard-sanitized-write', `${HMR_ORIGIN}/app/`)).toBe(true);
    expect(
      await ipc.invoke(BRIDGE_CHANNELS.reveal, `${HMR_ORIGIN}/app/`, 'frm_0123456789'),
    ).toEqual({ ok: true });
    expect(
      await ipc.invoke(BRIDGE_CHANNELS.reveal, 'http://127.0.0.1:9243/', 'frm_0123456789'),
    ).toEqual({ ok: false, reason: 'forbidden' });
  });

  it('trusts the Vite origin only with the flag: without it the same page is foreign', async () => {
    const { ports, app, ipc, windows } = fakeShell();
    await startShell(ports, CONFIG);
    const window = onlyWindow(windows);
    expect(window.loaded).toEqual([ORIGIN]);
    expect(window.navigateTo(`${HMR_ORIGIN}/app/`)).toBe(true);
    expect(app.decide?.('clipboard-sanitized-write', `${HMR_ORIGIN}/app/`)).toBe(false);
    expect(
      await ipc.invoke(BRIDGE_CHANNELS.reveal, `${HMR_ORIGIN}/app/`, 'frm_0123456789'),
    ).toEqual({ ok: false, reason: 'forbidden' });
    expect(await startShell(fakeShell().ports, { ...CONFIG, hmr: false })).toBe('started');
  });

  it('falls back to the studio’s built page and says so in the log when the Vite server does not answer', async () => {
    const { ports, windows, log } = fakeShell();
    windows.failLoads.push(HMR_PAGE);
    expect(await startShell(ports, { ...CONFIG, hmr: true })).toBe('started');
    expect(onlyWindow(windows).loaded).toEqual([HMR_PAGE, ORIGIN]);
    expect(log.lines.find((line) => line.msg === 'hmr-unavailable')).toMatchObject({
      level: 'warn',
    });
  });

  it('hands the start page over to the Vite page with intro=played, and falls back to the built page with it too', async () => {
    const handoff = `${HMR_PAGE}?intro=played`;
    const up = fakeShell();
    up.health.answer = undefined;
    up.launcher.onRun = () => {
      up.health.answer = healthOf();
    };
    expect(await startShell(up.ports, { ...CONFIG, hmr: true })).toBe('started');
    const loaded = onlyWindow(up.windows).loaded;
    expect(loaded).toHaveLength(2);
    expect(loaded[1]).toBe(handoff);

    const down = fakeShell();
    down.windows.failLoads.push(handoff);
    down.health.answer = undefined;
    down.launcher.onRun = () => {
      down.health.answer = healthOf();
    };
    await startShell(down.ports, { ...CONFIG, hmr: true });
    expect(onlyWindow(down.windows).loaded.slice(1)).toEqual([
      handoff,
      `${ORIGIN}/app/?intro=played`,
    ]);
  });

  it('follows a new studio port with the Vite page still loaded', async () => {
    const { ports, windows, tray, launcher, health, app } = fakeShell();
    let configured = 9301;
    await startShell(ports, {
      ...CONFIG,
      hmr: true,
      readConfigPort: () => Promise.resolve(configured),
    });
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
    // the Vite page, the start page while the backend restarts, the Vite page again
    const loaded = onlyWindow(windows).loaded;
    expect(loaded).toHaveLength(3);
    expect(loaded[0]).toBe(HMR_PAGE);
    expect(loaded[1]).toMatch(/^data:text\/html/);
    expect(loaded[2]).toBe(HMR_PAGE);
    expect(app.decide?.('clipboard-sanitized-write', 'http://127.0.0.1:9400/')).toBe(true);
    expect(app.decide?.('clipboard-sanitized-write', `${HMR_ORIGIN}/app/`)).toBe(true);
  });
});
