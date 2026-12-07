import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { createLoginItem, loginItemArgs } from './login-item.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';
import { fakeLoginItemOs, settle } from './testing/fakes-tray.ts';
import { fakeOwner } from './testing/fakes-owner.ts';
import { installTray } from './tray.ts';
import { installQuit } from './quit.ts';

const DATA_DIR = join('E:\\', 'scratch', 'data');

describe('createLoginItem', () => {
  it('gives no login item when the app is not packaged, and never calls the OS', () => {
    const os = fakeLoginItemOs(false);
    expect(createLoginItem(os, {})).toBeUndefined();
    expect(os.calls).toEqual([]);
  });

  it('reads the OS each time (the OS is the source of truth) and writes it with the same arguments it reads with', () => {
    const os = fakeLoginItemOs(true);
    const item = createLoginItem(os, {});
    const args: string[] = [];

    expect(item?.isEnabled()).toBe(false);
    item?.setEnabled(true);
    expect(os.entry).toEqual(args);
    expect(item?.isEnabled()).toBe(true);

    // The user switches it off in Windows settings: the next read shows it, with no copy in the shell.
    os.entry = undefined;
    expect(item?.isEnabled()).toBe(false);

    item?.setEnabled(true);
    item?.setEnabled(false);
    expect(os.entry).toBeUndefined();
    expect(os.calls.map((call) => call.kind)).toEqual([
      'get',
      'set:on',
      'get',
      'get',
      'set:on',
      'set:off',
    ]);
    for (const call of os.calls) expect(call.args).toEqual(args);
  });

  it('reads an entry the user switched off in Windows Startup apps as off; turning it on again enables it', () => {
    const os = fakeLoginItemOs(true);
    const item = createLoginItem(os, {});
    item?.setEnabled(true);
    os.disabled = true;
    expect(item?.isEnabled()).toBe(false);
    item?.setEnabled(true);
    expect(item?.isEnabled()).toBe(true);
  });

  it('passes a non-default --port on, and omits the default one', () => {
    expect(loginItemArgs({ port: 9301 })).toEqual(['--port', '9301']);
    expect(loginItemArgs({ port: 9240 })).toEqual([]);
  });

  it('reads an entry an older build wrote with --data-dir as off, and the switch rewrites it', () => {
    const os = fakeLoginItemOs(true);
    os.entry = ['--data-dir', 'E:\\elsewhere'];
    const item = createLoginItem(os, {});
    expect(item?.isEnabled()).toBe(false);
    item?.setEnabled(true);
    expect(os.entry).toEqual([]);
    expect(item?.isEnabled()).toBe(true);
  });
});

describe('autostart is off until the user switches it on', () => {
  it('starting the shell and opening the tray menu never write the login item', async () => {
    const fakes = fakeShell();
    const os = fakeLoginItemOs(true);
    const loginItem = createLoginItem(os, {});
    const ports = { ...fakes.ports, loginItem };
    const config = {
      dataDir: DATA_DIR,
      port: 9301,
      preloadPath: 'preload.cjs',
      buildId: FAKE_BUILD_ID,
    };

    expect(await startShell(ports, config)).toBe('started');
    fakes.tray.rightClick();
    await settle();

    expect(os.entry).toBeUndefined();
    expect(os.calls.filter((call) => call.kind !== 'get')).toEqual([]);
    const row = fakes.tray.menus
      .at(-1)
      ?.find((item) => item.kind === 'item' && item.id === 'toggle-autostart');
    expect(row).toMatchObject({ checked: false });
  });

  it('the tray row shows what the OS says and flips it', async () => {
    const fakes = fakeShell();
    const os = fakeLoginItemOs(true);
    const ports = { ...fakes.ports, loginItem: createLoginItem(os, {}) };
    const config = { dataDir: DATA_DIR, port: 9301, buildId: FAKE_BUILD_ID };
    const { owner, confirm } = fakeOwner(fakes);
    installTray({
      ports,
      config,
      currentPort: () => config.port,
      onPortChange: () => undefined,
      openStudio: () => undefined,
      quit: installQuit(ports, config, true, confirm),
      owner,
      confirm,
    });
    fakes.tray.rightClick();
    await settle();
    fakes.tray.pick('toggle-autostart');
    await settle();
    expect(os.entry).toEqual([]);
  });

  it('a dev run has no autostart row and no OS call', async () => {
    const fakes = fakeShell();
    const os = fakeLoginItemOs(false);
    const config = {
      dataDir: DATA_DIR,
      port: 9301,
      preloadPath: 'preload.cjs',
      buildId: FAKE_BUILD_ID,
    };
    const ports = { ...fakes.ports, loginItem: createLoginItem(os, {}) };
    await startShell(ports, config);
    fakes.tray.rightClick();
    await settle();
    fakes.tray.pick('toggle-autostart');
    await settle();
    const ids = fakes.tray.menus.at(-1)?.map((item) => (item.kind === 'separator' ? '-' : item.id));
    expect(ids).not.toContain('toggle-autostart');
    expect(os.calls).toEqual([]);
  });

  it('only electron-ports.ts reaches the real login item', () => {
    const here = import.meta.dirname;
    const code = (name: string): string =>
      readFileSync(join(here, name), 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\/?\*|\/\/)/.test(line))
        .join('\n');
    const users = readdirSync(here)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
      .filter((name) => /\b(?:set|get)LoginItemSettings\b/.test(code(name)));
    expect(users).toEqual(['electron-ports.ts']);
  });
});
