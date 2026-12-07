import { afterEach, describe, expect, it } from 'vitest';

import {
  agentActivitySource,
  appShellBridge,
  lookShellBridge,
  questionShellBridge,
  shellBridge,
  windowShellBridge,
  zoomShellBridge,
} from './shell-bridge.ts';
import type { ShellAnswer, ShellBridge } from './shell-bridge.ts';

/** A bridge that records what the page asked and answers what a test sets. */
const fakeBridge = (answer: ShellAnswer = { ok: true }) => {
  const drags: (readonly string[])[] = [];
  const bridge: ShellBridge = {
    startDrag: (ids) => {
      drags.push(ids);
      return Promise.resolve(answer);
    },
    reveal: () => Promise.resolve(answer),
    pickFolder: () => Promise.resolve(null),
  };
  return { bridge, drags };
};

const install = (value: unknown): void => {
  Reflect.set(window, 'onartShell', value);
};

afterEach(() => {
  Reflect.deleteProperty(window, 'onartShell');
});

describe('shellBridge', () => {
  it('is undefined in a browser, where nothing is exposed', () => {
    expect(shellBridge()).toBeUndefined();
  });

  it('finds the bridge the shell exposes, read at the moment of use', () => {
    const { bridge } = fakeBridge();
    install(bridge);
    expect(shellBridge()).toBe(bridge);
    Reflect.deleteProperty(window, 'onartShell');
    expect(shellBridge()).toBeUndefined();
  });

  it('takes an incomplete or foreign value for no bridge', () => {
    for (const odd of [
      null,
      'shell',
      7,
      {},
      { startDrag: () => undefined, reveal: () => undefined },
    ]) {
      install(odd);
      expect(shellBridge()).toBeUndefined();
    }
  });
});

describe('appShellBridge', () => {
  const frames = fakeBridge().bridge;
  const program = {
    getAutostart: () => Promise.resolve({ available: true, enabled: false }),
    setAutostart: () => Promise.resolve({ available: true, enabled: true }),
    getDataFolder: () => Promise.resolve({ path: 'E:\\Data', changeable: true }),
    setDataFolder: () => Promise.resolve({ ok: true as const }),
  };

  it('is undefined in a browser and in a shell that only has the frame calls', () => {
    expect(appShellBridge()).toBeUndefined();
    install(frames);
    expect(shellBridge()).toBe(frames);
    expect(appShellBridge()).toBeUndefined();
  });

  it('finds a bridge that also has the program settings, and refuses one that lacks a call', () => {
    const whole = { ...frames, ...program };
    install(whole);
    expect(appShellBridge()).toBe(whole);
    install({ ...frames, ...program, setDataFolder: undefined });
    expect(appShellBridge()).toBeUndefined();
  });
});

describe('questionShellBridge', () => {
  const frames = fakeBridge().bridge;
  const questions = {
    onQuestion: () => () => undefined,
    answerQuestion: () => Promise.resolve({ ok: true as const }),
  };

  it('is undefined in a browser and in a shell that asks on a page of its own', () => {
    expect(questionShellBridge()).toBeUndefined();
    install(frames);
    expect(questionShellBridge()).toBeUndefined();
  });

  it('finds a bridge that carries the questions, and refuses one that lacks a call', () => {
    const whole = { ...frames, ...questions };
    install(whole);
    expect(questionShellBridge()).toBe(whole);
    install({ ...frames, ...questions, answerQuestion: undefined });
    expect(questionShellBridge()).toBeUndefined();
  });
});

describe('zoomShellBridge', () => {
  const frames = fakeBridge().bridge;
  const zoom = {
    getZoom: () => Promise.resolve({ available: true, factor: 1, steps: [1, 1.1] }),
    zoomAction: () => Promise.resolve({ available: true, factor: 1.1, steps: [1, 1.1] }),
    onZoom: () => () => undefined,
  };

  it('is undefined in a browser and in a shell that does not zoom', () => {
    expect(zoomShellBridge()).toBeUndefined();
    install(frames);
    expect(zoomShellBridge()).toBeUndefined();
  });

  it('finds a bridge that carries the zoom, and refuses one that lacks a call', () => {
    const whole = { ...frames, ...zoom };
    install(whole);
    expect(zoomShellBridge()).toBe(whole);
    install({ ...frames, ...zoom, onZoom: undefined });
    expect(zoomShellBridge()).toBeUndefined();
  });
});

describe('agentActivitySource', () => {
  const activity = { name: 'tester', at: 1, ttlSec: 20, call: 'GET /shot' };

  /** A bridge with the agent strip's two members; `listeners` are the ones subscribed now. */
  const agentBridge = (agent: unknown = true) => {
    const listeners = new Set<(event: typeof activity) => void>();
    const bridge = {
      ...fakeBridge().bridge,
      agent,
      onAgentActivity(listener: (event: typeof activity) => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
    return { bridge, listeners };
  };

  it('is undefined in a browser and in a shell whose agent API is off', () => {
    expect(agentActivitySource()).toBeUndefined();
    install(fakeBridge().bridge);
    expect(agentActivitySource()).toBeUndefined();
    install(agentBridge(false).bridge);
    expect(agentActivitySource()).toBeUndefined();
    install(agentBridge('yes').bridge);
    expect(agentActivitySource()).toBeUndefined();
  });

  it('is undefined when the flag is on but the listener is missing (an odd preload)', () => {
    install({ ...fakeBridge().bridge, agent: true });
    expect(agentActivitySource()).toBeUndefined();
  });

  it('subscribes through the bridge and stops with the function it returns', () => {
    const { bridge, listeners } = agentBridge();
    install(bridge);
    const heard: unknown[] = [];
    const stop = agentActivitySource()?.((event) => heard.push(event));
    expect(listeners.size).toBe(1);
    for (const listener of listeners) listener(activity);
    expect(heard).toEqual([activity]);
    stop?.();
    expect(listeners.size).toBe(0);
  });

  it('takes a listener that returns no stop function for one that cannot be stopped', () => {
    install({ ...fakeBridge().bridge, agent: true, onAgentActivity: () => undefined });
    const stop = agentActivitySource()?.(() => undefined);
    expect(stop).toBeTypeOf('function');
    expect(() => stop?.()).not.toThrow();
  });
});

describe('windowShellBridge', () => {
  const windowCalls = {
    windowAction: () => Promise.resolve({ ok: true }),
    getWindowState: () => Promise.resolve({ maximized: false }),
    onWindowState: () => () => undefined,
  };

  it('is undefined in a browser, and in a shell that keeps the system frame', () => {
    expect(windowShellBridge()).toBeUndefined();
    install(fakeBridge().bridge);
    expect(windowShellBridge()).toBeUndefined();
  });

  it('finds the bridge that also has the three window calls', () => {
    const bridge = { ...fakeBridge().bridge, ...windowCalls };
    install(bridge);
    expect(windowShellBridge()).toBe(bridge);
  });

  it('takes a bridge with only some of the window calls for none', () => {
    for (const call of Object.keys(windowCalls)) {
      const partial = Object.fromEntries(
        Object.entries({ ...fakeBridge().bridge, ...windowCalls }).filter(
          ([name]) => name !== call,
        ),
      );
      install(partial);
      expect(windowShellBridge(), `without ${call}`).toBeUndefined();
    }
  });
});

describe('lookShellBridge', () => {
  it('is the bridge only where the shell keeps the look, and none in a browser or an older shell', () => {
    const { bridge } = fakeBridge();
    expect(lookShellBridge()).toBeUndefined();
    install(bridge);
    expect(lookShellBridge()).toBeUndefined();
    const whole = {
      ...bridge,
      look: undefined,
      setLook: () => Promise.resolve(undefined),
      onLook: () => () => undefined,
    };
    install(whole);
    expect(lookShellBridge()).toBe(whole);
  });
});
