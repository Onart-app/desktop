import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DOWN_TIMEOUT_MS, installQuit } from './quit.ts';
import { leadDownArgs } from './server-lifecycle.ts';
import { failedStdout, fakeShell, healthOf } from './testing/fakes.ts';
import { FAKE_ORIGIN, fakeOwner } from './testing/fakes-owner.ts';
import { memoryOf, partOf, settle, statusOf } from './testing/fakes-tray.ts';
import { TRAY_CONFIG as CONFIG, trayWorld as world } from './testing/fakes-tray-world.ts';
import { words } from './speech.ts';
import { createStudioEndpoint } from './studio-endpoint.ts';
import { installTray, trayImageFor } from './tray.ts';

const ORIGIN = 'http://127.0.0.1:9301';

describe('the tray picture', () => {
  /** A tray over a taskbar of the given theme, with no menu machinery of the `world`. */
  const trayOn = (dark: boolean) => {
    const fakes = fakeShell();
    fakes.theme.dark = dark;
    const { owner, confirm } = fakeOwner(fakes);
    installTray({
      ports: fakes.ports,
      config: CONFIG,
      currentPort: () => CONFIG.port,
      onPortChange: () => undefined,
      openStudio: () => undefined,
      quit: installQuit(fakes.ports, CONFIG, true, confirm),
      owner,
      confirm,
    });
    return fakes;
  };

  it('swaps the picture when the system theme changes, and only then', () => {
    const w = trayOn(true);
    expect(w.tray.images).toEqual(['dark']);
    w.theme.switchTo(false);
    expect(w.tray.image).toBe('light');
    w.theme.switchTo(true);
    expect(w.tray.images).toEqual(['dark', 'light', 'dark']);
  });
});

describe('the tray icon', () => {
  it('is created with the product name, and a click opens the studio', () => {
    const w = world();
    expect(w.tray.tooltip).toBe('Onart');
    w.tray.click();
    expect(w.opened()).toBe(1);
  });

  it('builds the menu from memory.status when the user right-clicks', async () => {
    const w = world();
    w.api.memoryAnswer = memoryOf([partOf({ name: 'Qwen-Image 2.1' })]);
    w.tray.rightClick();
    await settle();
    expect(w.ids()).toContain('load-all');

    w.api.memoryAnswer = memoryOf([
      partOf({ name: 'Qwen-Image 2.1', state: 'loaded', place: 'vram' }),
    ]);
    w.tray.rightClick();
    await settle();
    expect(w.tray.menus).toHaveLength(2);
    expect(w.ids()).toContain('unload-all');
    expect(w.ids()).not.toContain('load-all');

    w.api.memoryAnswer = undefined;
    w.tray.rightClick();
    await settle();
    expect(w.ids()).not.toContain('stop-backend');
  });
});

describe('the actions', () => {
  it('«Відкрити студію» shows the window', async () => {
    const w = world();
    await w.choose('open-studio');
    expect(w.opened()).toBe(1);
  });

  it('«Відкрити в браузері» opens the studio’s origin in the system browser', async () => {
    const w = world();
    await w.choose('open-browser');
    expect(w.app.opened).toEqual([ORIGIN]);
  });

  it('«Відкрити в браузері» follows a port the watch moved the shell to, and a restart there is no port change', async () => {
    const changes: number[] = [];
    const w = world(false, { onPortChange: (port) => changes.push(port) });
    w.movePort(9400);
    await w.choose('open-browser');
    expect(w.app.opened).toEqual(['http://127.0.0.1:9400']);
    w.launcher.onRun = () => {
      const last = w.launcher.runs.at(-1)?.command;
      w.health.answer = last === 'down' ? undefined : healthOf();
    };
    w.launcher.answer = {
      exitCode: 0,
      stdout: `${JSON.stringify({ state: 'running', pid: 4242, port: 9400 })}\n`,
      stderr: '',
      timedOut: false,
    };
    await w.choose('restart-backend');
    expect(changes).toEqual([]);
  });

  it('«Усе з памʼяті» calls memory.unload once, and «Усе в памʼять» memory.load', async () => {
    const w = world();
    await w.choose('unload-all');
    expect(w.api.unloadCalls).toBe(1);
    expect(w.api.loadCalls).toBe(0);
    await w.choose('load-all');
    expect(w.api.loadCalls).toBe(1);
    expect(w.api.unloadCalls).toBe(1);
  });

  it('survives a refused load and a refused unload (a job started since the menu was built)', async () => {
    const w = world();
    w.api.loadFails = true;
    await w.choose('load-all');
    w.api.unloadFails = true;
    await w.choose('unload-all');
    expect(w.api.loadCalls).toBe(1);
    expect(w.api.unloadCalls).toBe(1);
    expect(w.app.exits).toEqual([]);
    // a refused act leaves its trace in the shell's log
    expect(w.log.lines.filter((line) => line.msg === 'tray-action-failed')).toHaveLength(2);
    expect(w.log.lines[0]?.fields).toMatchObject({ id: 'load-all' });
  });

  it('«Зупинити бекенд» runs `down` and does not start the server again', async () => {
    const w = world();
    await w.choose('stop-backend');
    expect(w.launcher.runs).toEqual([
      { command: 'down', args: leadDownArgs(CONFIG), timeoutMs: DOWN_TIMEOUT_MS },
    ]);
  });

  it('«Перезапустити бекенд» runs `down`, then `up`, showing «starting» until the server answers', async () => {
    const w = world();
    w.launcher.onRun = () => {
      const last = w.launcher.runs.at(-1)?.command;
      w.health.answer = last === 'down' ? undefined : healthOf();
    };
    await w.choose('restart-backend');
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'up']);
    // The one window shows the start page while the server starts, then the studio again; no other window is made.
    expect(w.windows.created).toEqual([w.window]);
    expect(w.window.loaded).toHaveLength(2);
    expect(w.window.loaded[0]).toMatch(/^data:text\/html/);
    expect(w.window.loaded[1]).toBe(FAKE_ORIGIN);
    expect(w.owner.showing()).toBe('studio');
    expect(w.window.calls).toContain('show');
  });

  it('after a port change in the config, a restart finds the studio on the new port and tells the window', async () => {
    const changes: number[] = [];
    const endpoint = createStudioEndpoint(9301);
    const w = world(false, {
      config: { ...CONFIG, readConfigPort: () => Promise.resolve(9400), endpoint },
      onPortChange: (port) => changes.push(port),
    });
    w.launcher.onRun = () => {
      const last = w.launcher.runs.at(-1)?.command;
      w.health.answer = last === 'down' ? undefined : healthOf();
    };
    w.launcher.answer = {
      exitCode: 0,
      stdout: `${JSON.stringify({ state: 'running', pid: 4242, port: 9400 })}\n`,
      stderr: '',
      timedOut: false,
    };
    await w.choose('restart-backend');
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'up']);
    expect(changes).toEqual([9400]);
    expect(endpoint.origin()).toBe('http://127.0.0.1:9400');

    await w.choose('open-browser');
    expect(w.app.opened).toEqual(['http://127.0.0.1:9400']);
  });

  it('runs one stop or restart at a time and greys the two rows meanwhile', async () => {
    const w = world();
    let release = (): void => undefined;
    w.launcher.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await w.choose('stop-backend');
    await w.choose('restart-backend');
    expect(w.launcher.runs).toHaveLength(1);

    const rows = w.lastMenu().filter((item) => item.kind === 'item');
    expect(rows.find((item) => item.id === 'stop-backend')?.enabled).toBe(false);
    expect(rows.find((item) => item.id === 'restart-backend')?.enabled).toBe(false);

    release();
    await settle();
    w.tray.rightClick();
    await settle();
    const after = w.lastMenu().filter((item) => item.kind === 'item');
    expect(after.find((item) => item.id === 'restart-backend')?.enabled).toBe(true);
  });

  it('«Автозапуск» flips the OS setting through the login item', async () => {
    const w = world(true);
    await w.choose('toggle-autostart');
    expect(w.loginItem.enabled).toBe(true);
    await w.choose('toggle-autostart');
    expect(w.loginItem.enabled).toBe(false);
  });

  it('shows no autostart row, and the action does nothing, without a login item', async () => {
    const w = world(false);
    w.tray.rightClick();
    await settle();
    expect(w.ids()).not.toContain('toggle-autostart');
    w.tray.pick('toggle-autostart');
    await settle();
    expect(w.loginItem.enabled).toBe(false);
  });

  it('«Вийти» goes through the quit machine: stops the server, then exits', async () => {
    const w = world();
    await w.choose('quit');
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
    expect(w.app.exits).toEqual([0]);
    expect(w.tray.disposed).toBe(true);
  });

  it('«Вийти» while the helper’s LLM call holds the GPU lane asks first too', async () => {
    const w = world();
    w.api.statusAnswer = statusOf({
      llm: [
        {
          id: 'llm_0123456789',
          kind: 'prompt',
          state: 'running',
          label: 'a cat',
          author: 'agent',
          createdAt: '2026-10-20T10:00:00.000Z',
        },
      ],
    });
    await w.choose('quit');
    expect(w.page()).toContain(words().busyWarning.confirm.quit);
    w.press('no');
    await settle();
    expect(w.launcher.runs).toEqual([]);
  });

  it('«Вийти» with a job running asks first, and a cancel keeps everything', async () => {
    const w = world();
    w.api.statusAnswer = statusOf({ waitingGpu: 1 });
    await w.choose('quit');
    expect(w.page()).toContain(words().busyWarning.things.queue);
    w.press('no');
    await settle();
    expect(w.launcher.runs).toEqual([]);
    expect(w.app.exits).toEqual([]);
  });

  it('«Звіт для підтримки» with no studio writes the report over the shell’s data folder and shows it in Explorer', async () => {
    const w = world();
    w.api.memoryAnswer = undefined;
    const file = join(CONFIG.dataDir, 'Onart-report-2026-12-08-1432.zip');
    w.launcher.answer = {
      exitCode: 0,
      stdout: `${JSON.stringify({ file: { win: file, wsl: '/mnt/e/x' }, bytes: 10 })}\n`,
      stderr: '',
      timedOut: false,
    };
    await w.choose('support-report');
    expect(w.launcher.runs.map(({ command, args }) => [command, args])).toEqual([
      ['report', ['--data-dir', CONFIG.dataDir]],
    ]);
    expect(w.app.revealed).toEqual([file]);

    w.launcher.answer = {
      exitCode: 1,
      stdout: failedStdout('CONFLICT', 'no room', { reason: 'low-disk' }),
      stderr: '',
      timedOut: false,
    };
    await w.choose('support-report');
    expect(w.page()).toContain(words().tray.reportFailed.room);
    expect(w.app.revealed).toHaveLength(1);
    w.press('yes');
    await settle();
    expect(w.launcher.runs.map(({ command }) => command)).toEqual(['report', 'report', 'report']);
  });
});

describe('quit and restart never race', () => {
  it('a quit during a restart’s `up` waits for it, then stops the server it started', async () => {
    const w = world();
    let release = (): void => undefined;
    w.launcher.onRun = () => {
      const last = w.launcher.runs.at(-1)?.command;
      w.health.answer = last === 'down' ? undefined : healthOf();
      if (last === 'up') {
        w.launcher.hold = new Promise<void>((resolve) => {
          release = resolve;
        });
      }
    };
    await w.choose('restart-backend');
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'up']);
    await w.choose('quit');
    expect(w.launcher.runs).toHaveLength(2);
    expect(w.app.exits).toEqual([]);

    release();
    await settle();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'up', 'down']);
    expect(w.app.exits).toEqual([0]);
  });

  it('a restart picked while the quit stops the server does not start it again', async () => {
    const w = world();
    let release = (): void => undefined;
    w.launcher.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await w.choose('quit');
    expect(w.tray.tooltip).toBe(words().quit.stopping);
    await w.choose('restart-backend');
    release();
    await settle();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down']);
    expect(w.app.exits).toEqual([0]);
  });

  it('a quit during a restart’s `down` cancels the restart’s `up`', async () => {
    const w = world();
    let release = (): void => undefined;
    w.launcher.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await w.choose('restart-backend');
    await w.choose('quit');
    release();
    await settle();
    expect(w.launcher.runs.map((run) => run.command)).toEqual(['down', 'down']);
    expect(w.app.exits).toEqual([0]);
  });
});

describe('tray picture', () => {
  it('picks the picture from the taskbar theme: white O on dark, near-black on light', () => {
    expect(trayImageFor(true)).toBe('dark');
    expect(trayImageFor(false)).toBe('light');
  });
});
