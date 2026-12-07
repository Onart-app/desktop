import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { installInputFixture } from '../../testing/cdp-fixtures.ts';
import { fakeAgentWindow, fakeDebugger } from '../../testing/fakes-agent.ts';
import { createCdpSession } from './session.ts';
import {
  applyViewport,
  createViewportState,
  forgetViewport,
  isEmulated,
  parseViewport,
} from './viewport.ts';

import type { ViewportRequest } from './viewport.ts';

const setup = () => {
  const door = fakeDebugger();
  installInputFixture(door);
  const window = fakeAgentWindow();
  const state = createViewportState();
  const tools = { cdp: createCdpSession(door, { focusEmulation: false }), window, state };
  return { door, window, state, tools };
};

const request = (body: unknown): ViewportRequest => {
  const parsed = parseViewport(body);
  if ('error' in parsed) throw new Error(parsed.error);
  return parsed.value;
};

describe('parseViewport', () => {
  it('reads a size, the phone and the reset', () => {
    expect(request({ width: 1024, height: 768.4 })).toEqual({
      mode: 'size',
      width: 1024,
      height: 768,
    });
    expect(request({ phone: true })).toEqual({ mode: 'phone', landscape: false });
    expect(request({ phone: true, landscape: true })).toEqual({ mode: 'phone', landscape: true });
    expect(request({ reset: true })).toEqual({ mode: 'reset' });
  });

  it('refuses a missing, tiny or huge size', () => {
    expect(parseViewport({})).toEqual({
      error: 'give width and height, or phone: true, or reset: true',
    });
    expect(parseViewport({ width: 100, height: 800 })).toMatchObject({
      error: expect.stringContaining('width') as string,
    });
    expect(parseViewport({ width: 800, height: 9000 })).toMatchObject({
      error: expect.stringContaining('height') as string,
    });
    expect(parseViewport('1024x768')).toMatchObject({ error: expect.any(String) as string });
  });
});

describe('applyViewport', () => {
  it('resizes the window when the size fits the display, with no emulation', async () => {
    const { door, window, state, tools } = setup();
    await applyViewport(tools, request({ width: 1024, height: 768 }));
    expect(window.sizes).toEqual([{ width: 1024, height: 768 }]);
    expect(door.callsOf('Emulation.setDeviceMetricsOverride')).toHaveLength(0);
    expect(state).toMatchObject({ kind: 'window', width: 1024, height: 768 });
    expect(isEmulated(state)).toBe(false);
  });

  it('asks for less when the page comes out wider than the size asked (an invisible window border)', async () => {
    const { window, tools } = setup();
    window.onScript = () => Promise.resolve([1016, 808, 1]);
    await applyViewport(tools, request({ width: 1000, height: 800 }));
    expect(window.sizes).toEqual([
      { width: 1000, height: 800 },
      { width: 984, height: 792 },
    ]);
  });

  it('turns the page size back through the zoom before comparing it', async () => {
    const { window, tools } = setup();
    window.current = { ...window.current, scaleFactor: 1.25 };
    window.onScript = () => Promise.resolve([800, 640, 1.25 * 1.25]);
    await applyViewport(tools, request({ width: 1000, height: 800 }));
    expect(window.sizes).toEqual([{ width: 1000, height: 800 }]);
  });

  it('keeps the size when the page does not answer', async () => {
    const { window, state, tools } = setup();
    window.onScript = () => Promise.reject(new Error('navigating'));
    await applyViewport(tools, request({ width: 1000, height: 800 }));
    expect(window.sizes).toEqual([{ width: 1000, height: 800 }]);
    expect(state).toMatchObject({ kind: 'window', width: 1000, height: 800 });
  });

  it('emulates a size larger than the display, since Windows would clamp the window', async () => {
    const { door, window, state, tools } = setup();
    await applyViewport(tools, request({ width: 2560, height: 1440 }));
    expect(window.sizes).toEqual([]);
    expect(door.callsOf('Emulation.setDeviceMetricsOverride')[0]?.params).toEqual({
      width: 2560,
      height: 1440,
      deviceScaleFactor: 1,
      mobile: false,
    });
    expect(isEmulated(state)).toBe(true);
  });

  it('emulates the phone: 390 x 844 at 3x, mobile, with touch', async () => {
    const { door, state, tools } = setup();
    await applyViewport(tools, request({ phone: true }));
    expect(door.callsOf('Emulation.setDeviceMetricsOverride')[0]?.params).toEqual({
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
    });
    expect(door.callsOf('Emulation.setTouchEmulationEnabled')[0]?.params).toEqual({
      enabled: true,
      maxTouchPoints: 5,
    });
    expect(state).toMatchObject({ kind: 'emulated', phone: true, deviceScaleFactor: 3 });
  });

  it('turns the phone on its side: 844 x 390, still mobile with touch', async () => {
    const { door, state, tools } = setup();
    await applyViewport(tools, request({ phone: true, landscape: true }));
    expect(door.callsOf('Emulation.setDeviceMetricsOverride')[0]?.params).toEqual({
      width: 844,
      height: 390,
      deviceScaleFactor: 3,
      mobile: true,
    });
    expect(door.callsOf('Emulation.setTouchEmulationEnabled')[0]?.params).toMatchObject({
      enabled: true,
    });
    expect(state).toMatchObject({ phone: true, width: 844, height: 390 });
  });

  it('takes the phone mark off the page when the debugger goes away while the phone stands', async () => {
    const { door, state, tools } = setup();
    tools.cdp.onReset(() => {
      forgetViewport(tools.cdp, state);
    });
    await applyViewport(tools, request({ phone: true }));
    const before = door.callsOf('Runtime.evaluate').length;
    door.lose('target closed');
    expect(state).toMatchObject({ kind: 'none', phone: false });
    await tools.cdp.ensure();
    await Promise.resolve();
    const calls = door.callsOf('Runtime.evaluate');
    expect(calls).toHaveLength(before + 1);
    expect(calls.at(-1)?.params).toEqual({
      expression: expect.stringContaining('removeAttribute') as string,
    });
  });

  it('sends no page call when the debugger goes away on a PC-sized page', async () => {
    const { door, state, tools } = setup();
    tools.cdp.onReset(() => {
      forgetViewport(tools.cdp, state);
    });
    await applyViewport(tools, request({ width: 1024, height: 768 }));
    door.lose('target closed');
    expect(door.callsOf('Runtime.evaluate')).toHaveLength(0);
  });

  it('clears an emulation before it applies a window size, and on reset puts the window back', async () => {
    const { door, window, state, tools } = setup();
    await applyViewport(tools, request({ phone: true }));
    await applyViewport(tools, request({ width: 1024, height: 768 }));
    expect(door.callsOf('Emulation.clearDeviceMetricsOverride')).toHaveLength(1);
    expect(state.kind).toBe('window');

    await applyViewport(tools, request({ reset: true }));
    // The size the window had at the first change: 1440 x 860.
    expect(window.sizes.at(-1)).toEqual({ width: 1440, height: 860 });
    expect(state).toMatchObject({ kind: 'none', base: undefined });
  });

  it("marks the page as a phone's while the phone layout stands, so the window buttons draw nowhere, and takes the mark off after", async () => {
    const { door, state, tools } = setup();
    await applyViewport(tools, request({ phone: true }));
    const mark = door.callsOf('Page.addScriptToEvaluateOnNewDocument')[0]?.params as {
      source: string;
    };
    expect(mark.source).toContain('data-onart-phone');
    expect(door.callsOf('Runtime.evaluate').map((call) => call.params)).toContainEqual({
      expression: mark.source,
    });
    expect(state.markScript).toBe('7');

    await applyViewport(tools, request({ width: 2560, height: 1440 }));
    expect(door.callsOf('Page.removeScriptToEvaluateOnNewDocument')[0]?.params).toEqual({
      identifier: '7',
    });
    expect(door.callsOf('Runtime.evaluate').at(-1)?.params).toEqual({
      expression: expect.stringContaining('removeAttribute') as string,
    });
    expect(state.markScript).toBeUndefined();
  });

  it('sets the mark even where `<html>` does not exist yet: a script for a new document runs before the root is parsed', async () => {
    const { door, tools } = setup();
    await applyViewport(tools, request({ phone: true }));
    const { source } = door.callsOf('Page.addScriptToEvaluateOnNewDocument')[0]?.params as {
      source: string;
    };
    const marked: string[] = [];
    const root = { setAttribute: (name: string) => marked.push(name) };
    let watching = false;
    let wake: () => void = () => undefined;
    class Watch {
      constructor(callback: () => void) {
        wake = callback;
      }
      observe(): void {
        watching = true;
      }
      disconnect(): void {
        watching = false;
      }
    }
    const page: { documentElement: typeof root | null } = { documentElement: null };

    runInNewContext(source, { document: page, MutationObserver: Watch });
    expect(marked).toEqual([]);
    expect(watching).toBe(true);

    page.documentElement = root;
    wake();
    expect(marked).toEqual(['data-onart-phone']);
    expect(watching).toBe(false);
  });

  it('puts the window back on reset after a narrow size and then the phone', async () => {
    const { door, window, state, tools } = setup();
    await applyViewport(tools, request({ width: 560, height: 700 }));
    await applyViewport(tools, request({ phone: true }));
    expect(state.kind).toBe('emulated');

    await applyViewport(tools, request({ reset: true }));
    // the window is the instance's own size again (1440 x 860), not the 560 the narrow size left
    expect(window.sizes.at(-1)).toEqual({ width: 1440, height: 860 });
    expect(window.state().contentSize).toEqual({ width: 1440, height: 860 });
    expect(door.callsOf('Page.removeScriptToEvaluateOnNewDocument')).toHaveLength(1);
    expect(isEmulated(state)).toBe(false);
  });

  it('leaves a window alone on reset when nothing resized it', async () => {
    const { window, tools } = setup();
    await applyViewport(tools, request({ phone: true }));
    await applyViewport(tools, request({ reset: true }));
    expect(window.sizes).toEqual([]);
  });

  it('leaves the page alone on a plain size and its reset: a window that only changed size acts as any real window', async () => {
    const { door, tools } = setup();
    await applyViewport(tools, request({ width: 560, height: 700 }));
    await applyViewport(tools, request({ reset: true }));
    expect(door.callsOf('Runtime.evaluate')).toEqual([]);
  });

  it('touches no storage and reloads nothing on the phone and its reset: the SPA no longer saves its compact default', async () => {
    const { door, tools } = setup();
    await applyViewport(tools, request({ phone: true }));
    await applyViewport(tools, request({ reset: true }));
    const expressions = door
      .callsOf('Runtime.evaluate')
      .map((call) => (call.params as { expression: string }).expression);
    expect(expressions.some((expression) => expression.includes('localStorage'))).toBe(false);
  });

  it('turns an emulation off on reset', async () => {
    const { door, state, tools } = setup();
    await applyViewport(tools, request({ phone: true }));
    await applyViewport(tools, request({ reset: true }));
    expect(door.callsOf('Emulation.clearDeviceMetricsOverride')).toHaveLength(1);
    expect(door.callsOf('Emulation.setTouchEmulationEnabled').at(-1)?.params).toEqual({
      enabled: false,
    });
    expect(isEmulated(state)).toBe(false);
  });
});
