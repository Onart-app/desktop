/**
 * The «Застосунок» half of the bridge: autostart and the data folder, through the
 * registered IPC handlers (the sender check comes first) and through `buildBridge`'s reading of the answers.
 */
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS, buildBridge } from './bridge.ts';
import { studioOrigin } from './guards.ts';
import { registerBridgeHandlers } from './ipc.ts';
import { pointerFile } from './data-folder.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';
import { fakeLoginItem } from './testing/fakes-tray.ts';

import type { FakeLoginItem } from './testing/fakes-tray.ts';
import type { FakeShell } from './testing/fakes.ts';

const ORIGIN = studioOrigin(9240);
const PAGE = `${ORIGIN}/app/`;
const FOREIGN = ['https://evil.example/', 'file:///C:/x.html', 'about:blank', undefined];

const setup = (withLoginItem = true): FakeShell & { item: FakeLoginItem } => {
  const fake = fakeShell();
  const item = fakeLoginItem();
  registerBridgeHandlers(
    { ...fake.ports, ...(withLoginItem ? { loginItem: item } : {}) },
    () => ORIGIN,
  );
  return { ...fake, item };
};

describe('getAutostart and setAutostart', () => {
  it('read what Windows has, and are off by default', async () => {
    const { ipc, item } = setup();
    expect(await ipc.invoke(BRIDGE_CHANNELS.getAutostart, PAGE)).toEqual({
      available: true,
      enabled: false,
    });
    item.enabled = true;
    expect(await ipc.invoke(BRIDGE_CHANNELS.getAutostart, PAGE)).toEqual({
      available: true,
      enabled: true,
    });
  });

  it('write the value, read it back and answer with what was read', async () => {
    const { ipc, item } = setup();
    expect(await ipc.invoke(BRIDGE_CHANNELS.setAutostart, PAGE, true)).toEqual({
      available: true,
      enabled: true,
    });
    expect(item.enabled).toBe(true);
    expect(await ipc.invoke(BRIDGE_CHANNELS.setAutostart, PAGE, false)).toEqual({
      available: true,
      enabled: false,
    });
  });

  it('answer the real state when the write did not take, so the page rolls its switch back', async () => {
    const { ipc, item } = setup();
    item.setEnabled = () => undefined;
    expect(await ipc.invoke(BRIDGE_CHANNELS.setAutostart, PAGE, true)).toEqual({
      available: true,
      enabled: false,
    });
    item.setEnabled = () => {
      throw new Error('Windows refused');
    };
    expect(await ipc.invoke(BRIDGE_CHANNELS.setAutostart, PAGE, true)).toEqual({
      available: true,
      enabled: false,
    });
  });

  it('reads a login item that throws as off, and writes nothing for a value that is not a boolean', async () => {
    const { ipc, item } = setup();
    let writes = 0;
    item.setEnabled = () => {
      writes += 1;
    };
    for (const bad of ['true', 1, null, undefined, { on: true }]) {
      await ipc.invoke(BRIDGE_CHANNELS.setAutostart, PAGE, bad);
    }
    expect(writes).toBe(0);
    item.isEnabled = () => {
      throw new Error('registry');
    };
    expect(await ipc.invoke(BRIDGE_CHANNELS.getAutostart, PAGE)).toEqual({
      available: true,
      enabled: false,
    });
  });

  it('are unavailable without a login item (a dev run), and write nothing', async () => {
    const { ipc, item } = setup(false);
    const unavailable = { available: false, enabled: false };
    expect(await ipc.invoke(BRIDGE_CHANNELS.getAutostart, PAGE)).toEqual(unavailable);
    expect(await ipc.invoke(BRIDGE_CHANNELS.setAutostart, PAGE, true)).toEqual(unavailable);
    expect(item.enabled).toBe(false);
  });

  it('refuse a sender outside the studio origin, or one that is gone, and write nothing', async () => {
    const { ipc, item } = setup();
    for (const sender of FOREIGN) {
      const unavailable = { available: false, enabled: false };
      expect(await ipc.invoke(BRIDGE_CHANNELS.getAutostart, sender)).toEqual(unavailable);
      expect(await ipc.invoke(BRIDGE_CHANNELS.setAutostart, sender, true)).toEqual(unavailable);
    }
    expect(item.enabled).toBe(false);
  });
});

describe('getDataFolder and setDataFolder without a pointer to change', () => {
  it('say the folder cannot be changed and do nothing', async () => {
    const { ipc, api, launcher } = setup();
    expect(await ipc.invoke(BRIDGE_CHANNELS.getDataFolder, PAGE)).toEqual({
      path: '',
      changeable: false,
      root: null,
    });
    expect(await ipc.invoke(BRIDGE_CHANNELS.setDataFolder, PAGE, 'F:\\Art')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    expect(api.checked).toEqual([]);
    expect(launcher.runs).toEqual([]);
  });

  it('refuse a sender outside the studio origin before anything is judged', async () => {
    const { ipc, api, launcher } = setup();
    for (const sender of FOREIGN) {
      expect(await ipc.invoke(BRIDGE_CHANNELS.getDataFolder, sender)).toEqual({
        path: '',
        changeable: false,
        root: null,
      });
      expect(await ipc.invoke(BRIDGE_CHANNELS.setDataFolder, sender, 'F:\\Art')).toEqual({
        ok: false,
        reason: 'forbidden',
      });
    }
    expect(api.checked).toEqual([]);
    expect(launcher.runs).toEqual([]);
  });
});

describe('the shell wires the data folder', () => {
  const INSTALL = join('E:\\', 'Onart');
  const CONFIG = {
    dataDir: join(INSTALL, 'data'),
    port: 9240,
    preloadPath: 'preload.cjs',
    buildId: FAKE_BUILD_ID,
  };
  // a folder the pointer chose: its root is the user's, not the install folder (whose own `data` shows no root)
  const CHOSEN_ROOT = join('D:\\', 'Studio');

  it('lets the page see and change the folder when a pointer decides, and neither relaunches nor exits the app', async () => {
    const fake = fakeShell();
    const dataDir = join(CHOSEN_ROOT, 'data');
    await startShell(fake.ports, { ...CONFIG, dataDir, pointer: pointerFile(INSTALL) });
    expect(await fake.ipc.invoke(BRIDGE_CHANNELS.getDataFolder, PAGE)).toEqual({
      path: dataDir,
      changeable: true,
      root: CHOSEN_ROOT,
    });
    expect(await fake.ipc.invoke(BRIDGE_CHANNELS.setDataFolder, PAGE, 'F:\\Art\\Onart')).toEqual({
      ok: true,
    });
    expect(fake.files.texts.get(pointerFile(INSTALL))).toContain('F:\\\\Art\\\\Onart');
    expect(fake.api.switched).toEqual(['F:\\Art\\Onart']);
    expect(fake.app.relaunches).toBe(0);
    expect(fake.app.exits).toEqual([]);
    expect(await fake.ipc.invoke(BRIDGE_CHANNELS.getDataFolder, PAGE)).toMatchObject({
      path: 'F:\\Art\\Onart',
    });
  });

  it('keeps a run without a pointer (--data-dir, a dev run) from ever writing one', async () => {
    const fake = fakeShell();
    await startShell(fake.ports, CONFIG);
    expect(await fake.ipc.invoke(BRIDGE_CHANNELS.getDataFolder, PAGE)).toEqual({
      path: CONFIG.dataDir,
      root: null,
      changeable: false,
    });
    expect(await fake.ipc.invoke(BRIDGE_CHANNELS.setDataFolder, PAGE, 'F:\\Art\\Onart')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    // the window's remembered zoom is read at start, its look is kept in the shell's own folder; no pointer is written
    expect(
      fake.files.log.filter((line) => !line.startsWith('read:') && !line.includes('shell')),
    ).toEqual([]);
    expect(fake.app.relaunches).toBe(0);
  });
});

describe('buildBridge reads the answers', () => {
  const bridgeAnswering = (...answers: unknown[]) =>
    buildBridge({ invoke: () => Promise.resolve(answers.shift()) });

  it('reads autostart and the data folder, and takes anything odd for unavailable', async () => {
    const bridge = bridgeAnswering(
      { available: true, enabled: true },
      { available: true },
      'nonsense',
      undefined,
      { path: 'E:\\Studio\\data', changeable: true, root: 'E:\\Studio' },
      { path: 'E:\\x' },
      42,
    );
    expect(await bridge.getAutostart()).toEqual({ available: true, enabled: true });
    expect(await bridge.setAutostart(true)).toEqual({ available: true, enabled: false });
    expect(await bridge.getAutostart()).toEqual({ available: false, enabled: false });
    expect(await bridge.getAutostart()).toEqual({ available: false, enabled: false });
    expect(await bridge.getDataFolder()).toEqual({
      path: 'E:\\Studio\\data',
      changeable: true,
      root: 'E:\\Studio',
    });
    expect(await bridge.getDataFolder()).toEqual({ path: 'E:\\x', changeable: false, root: null });
    expect(await bridge.getDataFolder()).toEqual({ path: '', changeable: false, root: null });
  });

  it('reads the data-folder answers, and an unknown reason as failed', async () => {
    const bridge = bridgeAnswering(
      { ok: true },
      { ok: false, reason: 'busy' },
      { ok: false, reason: 'refused', why: 'foreign' },
      { ok: false, reason: 'surprise' },
      null,
    );
    expect(await bridge.setDataFolder('F:\\x')).toEqual({ ok: true });
    expect(await bridge.setDataFolder('F:\\x')).toEqual({ ok: false, reason: 'busy' });
    expect(await bridge.setDataFolder('F:\\x')).toEqual({
      ok: false,
      reason: 'refused',
      why: 'foreign',
    });
    expect(await bridge.setDataFolder('F:\\x')).toEqual({ ok: false, reason: 'failed' });
    expect(await bridge.setDataFolder('F:\\x')).toEqual({ ok: false, reason: 'failed' });
  });

  it('sends the switch and the path over their channels', async () => {
    const sent: unknown[][] = [];
    const bridge = buildBridge({
      invoke: (channel, ...args) => {
        sent.push([channel, ...args]);
        return Promise.resolve({ available: true, enabled: false });
      },
    });
    await bridge.getAutostart();
    await bridge.setAutostart(true);
    await bridge.getDataFolder();
    await bridge.setDataFolder('F:\\Art');
    expect(sent).toEqual([
      [BRIDGE_CHANNELS.getAutostart],
      [BRIDGE_CHANNELS.setAutostart, true],
      [BRIDGE_CHANNELS.getDataFolder],
      [BRIDGE_CHANNELS.setDataFolder, 'F:\\Art'],
    ]);
  });
});
