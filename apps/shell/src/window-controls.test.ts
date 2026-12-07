import { describe, expect, it } from 'vitest';

import { BRIDGE_CHANNELS, WINDOW_ACTIONS, WINDOW_STATE_CHANNEL, buildBridge } from './bridge.ts';
import { secureWebPreferences, studioOrigin } from './guards.ts';
import { startShell } from './shell.ts';
import { FAKE_BUILD_ID, fakeShell } from './testing/fakes.ts';
import { fakeInstanceShell, onlyWindow } from './testing/fakes-instance.ts';
import { fakeWindow } from './testing/fakes-window.ts';
import { registerWindowHandlers } from './window-controls.ts';

import type { BridgeInvoker } from './bridge.ts';
import type { ShellConfig } from './shell.ts';

const ORIGIN = studioOrigin(9301);
const FOREIGN = 'https://example.com/';

const CONFIG: ShellConfig = {
  dataDir: 'E:\\scratch\\data',
  port: 9301,
  preloadPath: 'E:\\scratch\\preload.cjs',
  buildId: FAKE_BUILD_ID,
};

/** The fake shell with a window registered the way `startShell` does, no studio start-up around it. */
const registered = () => {
  const fake = fakeShell();
  const window = fakeWindow({
    title: 't',
    width: 1,
    height: 1,
    webPreferences: secureWebPreferences('E:\\scratch\\preload.cjs'),
  });
  registerWindowHandlers(fake.ipc, window, () => ORIGIN);
  return { ...fake, window };
};

describe('the window handlers', () => {
  it('answers a foreign sender forbidden and touches nothing', () => {
    const { ipc, window } = registered();
    for (const action of WINDOW_ACTIONS) {
      expect(ipc.invoke(BRIDGE_CHANNELS.windowAction, FOREIGN, action)).toEqual({
        ok: false,
        reason: 'forbidden',
      });
    }
    expect(ipc.invoke(BRIDGE_CHANNELS.windowAction, undefined, 'close')).toEqual({
      ok: false,
      reason: 'forbidden',
    });
    expect(window.calls).toEqual([]);
  });

  it('reads a foreign sender’s state as not maximized, even while the window is maximized', () => {
    const { ipc, window } = registered();
    window.emitMaximize(true);
    expect(ipc.invoke(BRIDGE_CHANNELS.getWindowState, FOREIGN)).toEqual({ maximized: false });
    expect(ipc.invoke(BRIDGE_CHANNELS.getWindowState, ORIGIN)).toEqual({ maximized: true });
  });

  it('answers an unknown action or a non-string invalid and touches nothing', () => {
    const { ipc, window } = registered();
    for (const bad of ['quit', 'maximize', '', 7, null, undefined, { action: 'close' }]) {
      expect(ipc.invoke(BRIDGE_CHANNELS.windowAction, `${ORIGIN}/`, bad)).toEqual({
        ok: false,
        reason: 'invalid',
      });
    }
    expect(window.calls).toEqual([]);
  });

  it('minimizes, toggles maximize both ways, and closes through the normal close', () => {
    const { ipc, window } = registered();
    const call = (action: string): unknown =>
      ipc.invoke(BRIDGE_CHANNELS.windowAction, `${ORIGIN}/`, action);
    expect(call('minimize')).toEqual({ ok: true });
    expect(call('toggle-maximize')).toEqual({ ok: true });
    expect(call('toggle-maximize')).toEqual({ ok: true });
    expect(call('close')).toEqual({ ok: true });
    expect(window.calls).toEqual(['minimize', 'maximize', 'unmaximize', 'close']);
  });

  it('raises a window: shown and focused, restored first when it was minimized', () => {
    const { ipc, window } = registered();
    const call = (): unknown => ipc.invoke(BRIDGE_CHANNELS.windowAction, `${ORIGIN}/`, 'raise');
    expect(call()).toEqual({ ok: true });
    expect(window.calls).toEqual(['show', 'focus']);
    ipc.invoke(BRIDGE_CHANNELS.windowAction, `${ORIGIN}/`, 'minimize');
    window.calls.length = 0;
    expect(call()).toEqual({ ok: true });
    expect(window.calls).toEqual(['restore', 'show', 'focus']);
  });

  it('pushes the maximize state, whatever maximized it', () => {
    const { ipc, window } = registered();
    ipc.invoke(BRIDGE_CHANNELS.windowAction, `${ORIGIN}/`, 'toggle-maximize');
    window.emitMaximize(false); // Win+Down, a double click on the bar, Aero Snap
    window.emitMaximize(true);
    expect(window.sent).toEqual([
      { channel: WINDOW_STATE_CHANNEL, payload: { maximized: true } },
      { channel: WINDOW_STATE_CHANNEL, payload: { maximized: false } },
      { channel: WINDOW_STATE_CHANNEL, payload: { maximized: true } },
    ]);
  });
});

describe('the studio window', () => {
  it('«Закрити» hides the user’s window to the tray and leaves it alive', async () => {
    const { ports, ipc, windows } = fakeShell();
    await startShell(ports, CONFIG);
    const window = windows.created[0];
    expect(ipc.invoke(BRIDGE_CHANNELS.windowAction, `${ORIGIN}/`, 'close')).toEqual({ ok: true });
    expect(window?.calls.slice(-2)).toEqual(['close', 'hide']);
    expect(window?.hidden).toBe(true);
  });

  it('minimizes and maximizes only the studio window and tells the page', async () => {
    const { ports, ipc, windows } = fakeShell();
    await startShell(ports, CONFIG);
    const window = windows.created[0];
    ipc.invoke(BRIDGE_CHANNELS.windowAction, `${ORIGIN}/`, 'toggle-maximize');
    expect(await ipc.invoke(BRIDGE_CHANNELS.getWindowState, `${ORIGIN}/`)).toEqual({
      maximized: true,
    });
    expect(window?.sent).toEqual([{ channel: WINDOW_STATE_CHANNEL, payload: { maximized: true } }]);
  });
});

describe('an app instance’s window', () => {
  const INSTANCE = {
    name: 'try-1',
    scale: 1,
    width: 1440,
    height: 900,
    browser: false,
    idleMin: 30,
  };
  const instanceConfig = (browser: boolean): ShellConfig => ({
    ...CONFIG,
    port: 9271,
    explicitPort: true,
    acceptDevBuild: true,
    instance: { ...INSTANCE, browser },
    agent: { port: 9261, token: 'a'.repeat(64) },
  });

  it('is frameless too, with no minimum size (a phone-sized instance must open)', async () => {
    const { ports, windows } = fakeInstanceShell();
    await startShell(ports, instanceConfig(false));
    const options = onlyWindow(windows).options;
    expect(options).toMatchObject({ frameless: true, backgroundColor: '#0e0e0e' });
    expect(options).not.toHaveProperty('minWidth');
    expect(options).not.toHaveProperty('autoHideMenuBar');
  });

  it('answers the window calls for its own window, and «Закрити» quits it', async () => {
    const { ports, windows, ipc } = fakeInstanceShell();
    await startShell(ports, instanceConfig(false));
    const window = onlyWindow(windows);
    const origin = studioOrigin(9271);
    expect(ipc.invoke(BRIDGE_CHANNELS.windowAction, `${origin}/`, 'minimize')).toEqual({
      ok: true,
    });
    expect(window.calls).toContain('minimize');
    expect(ipc.invoke(BRIDGE_CHANNELS.windowAction, `${origin}/`, 'close')).toEqual({ ok: true });
    expect(window.calls.at(-1)).toBe('close');
  });

  it('under --browser the window keeps its system frame (no preload, so no buttons) and has no bridge to ask', async () => {
    const { ports, windows, ipc } = fakeInstanceShell();
    await startShell(ports, instanceConfig(true));
    expect(onlyWindow(windows).options.frameless).toBe(false);
    expect(ipc.channels()).toEqual([]);
  });
});

/** A preload IPC end that records the calls and keeps the push listeners. */
const preloadIpc = (answer: unknown = { ok: true }) => {
  const sent: unknown[][] = [];
  const listeners = new Set<(event: unknown, ...args: unknown[]) => void>();
  const invoker: BridgeInvoker = {
    invoke: (channel, ...args) => {
      sent.push([channel, ...args]);
      return Promise.resolve(answer);
    },
    on: (channel, listener) => {
      if (channel === WINDOW_STATE_CHANNEL) listeners.add(listener);
    },
    removeListener: (_channel, listener) => {
      listeners.delete(listener);
    },
  };
  return {
    invoker,
    sent,
    listeners,
    push: (payload: unknown): void => {
      for (const listener of listeners) listener({ sender: 'ipc-event' }, payload);
    },
  };
};

describe('the preload’s window calls', () => {
  it('sends the action over its channel and reads the answer', async () => {
    const ipc = preloadIpc();
    const bridge = buildBridge(ipc.invoker);
    expect(await bridge.windowAction('toggle-maximize')).toEqual({ ok: true });
    expect(ipc.sent).toEqual([[BRIDGE_CHANNELS.windowAction, 'toggle-maximize']]);
    const refused = buildBridge(preloadIpc({ ok: false, reason: 'forbidden' }).invoker);
    expect(await refused.windowAction('close')).toEqual({ ok: false, reason: 'forbidden' });
    const odd = buildBridge(preloadIpc('nonsense').invoker);
    expect(await odd.windowAction('close')).toEqual({ ok: false, reason: 'failed' });
  });

  it('reads the state, taking anything odd for not maximized', async () => {
    expect(await buildBridge(preloadIpc({ maximized: true }).invoker).getWindowState()).toEqual({
      maximized: true,
    });
    for (const odd of [{ maximized: 'yes' }, null, 'x', undefined, { maximized: 1 }]) {
      expect(await buildBridge(preloadIpc(odd).invoker).getWindowState()).toEqual({
        maximized: false,
      });
    }
  });

  it('hands the listener validated copies of the push, ignores hostile ones and stops on request', () => {
    const ipc = preloadIpc();
    const heard: unknown[] = [];
    const stop = buildBridge(ipc.invoker).onWindowState((state) => {
      heard.push(state);
    });
    const hostile = { maximized: true, extra: 'x', sender: {} };
    ipc.push(hostile);
    ipc.push({ maximized: false });
    ipc.push({ maximized: 'true' });
    ipc.push({ maximized: 1 });
    ipc.push(null);
    ipc.push('maximized');
    ipc.push({});
    expect(heard).toEqual([{ maximized: true }, { maximized: false }]);
    expect(heard[0]).not.toBe(hostile);
    stop();
    expect(ipc.listeners.size).toBe(0);
    ipc.push({ maximized: true });
    expect(heard).toHaveLength(2);
  });

  it('survives an IPC end that cannot listen', () => {
    const stop = buildBridge({ invoke: () => Promise.resolve(null) }).onWindowState(
      () => undefined,
    );
    expect(stop).toBeTypeOf('function');
    // a stop that throws fails the test here
    stop();
  });
});
