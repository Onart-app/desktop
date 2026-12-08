/**
 * The «Застосунок» half of the bridge: autostart, through the
 * registered IPC handlers (the sender check comes first) and through `buildBridge`'s reading of the answers.
 */
import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS, buildBridge } from './bridge.ts';
import { studioOrigin } from './guards.ts';
import { registerBridgeHandlers } from './ipc.ts';
import { fakeShell } from './testing/fakes.ts';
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

describe('buildBridge reads the answers', () => {
  const bridgeAnswering = (...answers: unknown[]) =>
    buildBridge({ invoke: () => Promise.resolve(answers.shift()) });

  it('reads autostart, and takes anything odd for unavailable', async () => {
    const bridge = bridgeAnswering(
      { available: true, enabled: true },
      { available: true },
      'nonsense',
      undefined,
    );
    expect(await bridge.getAutostart()).toEqual({ available: true, enabled: true });
    expect(await bridge.setAutostart(true)).toEqual({ available: true, enabled: false });
    expect(await bridge.getAutostart()).toEqual({ available: false, enabled: false });
    expect(await bridge.getAutostart()).toEqual({ available: false, enabled: false });
  });

  it('sends the switch over its channel', async () => {
    const sent: unknown[][] = [];
    const bridge = buildBridge({
      invoke: (channel, ...args) => {
        sent.push([channel, ...args]);
        return Promise.resolve({ available: true, enabled: false });
      },
    });
    await bridge.getAutostart();
    await bridge.setAutostart(true);
    expect(sent).toEqual([[BRIDGE_CHANNELS.getAutostart], [BRIDGE_CHANNELS.setAutostart, true]]);
  });
});
