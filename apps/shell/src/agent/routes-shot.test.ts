import { afterEach, describe, expect, it, vi } from 'vitest';

import { agentHarness, errorCode } from '../testing/agent-harness.ts';
import { installInputFixture, installPageFixture } from '../testing/cdp-fixtures.ts';
import { fakePng } from '../testing/fakes-agent.ts';

import { PAINT_LATE_HEADER, PAINT_WAIT_MS } from './handlers-shot.ts';

import type { AgentResponse } from './types.ts';

afterEach(() => {
  vi.useRealTimers();
});

const A = { caller: 'a1' };

describe('shot', () => {
  const sized = (response: AgentResponse): Record<string, string> => ({ ...response.headers });

  it('answers the window as a PNG with its CSS size and scale', async () => {
    const h = agentHarness();
    const response = await h.call('GET', '/shot');
    expect(response.status).toBe(200);
    expect(response.contentType).toBe('image/png');
    expect(response.body).toBeInstanceOf(Uint8Array);
    expect(sized(response)).toEqual({
      'x-css-width': '1440',
      'x-css-height': '860',
      'x-scale': '1',
    });
    // A visible window is captured as it is: no show, no minimize.
    expect(h.window.calls).toEqual(['capturePage']);
  });

  it('waits for the page to paint before it captures, and says so when the wait runs out', async () => {
    vi.useFakeTimers();
    const h = agentHarness();
    h.window.onScript = () => new Promise<never>(() => undefined);
    const pending = h.call('GET', '/shot');
    await vi.advanceTimersByTimeAsync(PAINT_WAIT_MS - 1);
    expect(h.window.calls).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    const response = await pending;
    expect(response.status).toBe(200);
    expect(sized(response)[PAINT_LATE_HEADER]).toBe('1');
    expect(h.window.calls).toEqual(['capturePage']);
  });

  it('divides by a window scale factor to get CSS pixels', async () => {
    const h = agentHarness();
    h.window.current = { ...h.window.current, scaleFactor: 2 };
    h.window.captures = [fakePng(2880, 1720)];
    expect(sized(await h.call('GET', '/shot'))).toEqual({
      'x-css-width': '1440',
      'x-css-height': '860',
      'x-scale': '2',
    });
  });

  it('answers 409 for a window hidden to the tray and never shows it', async () => {
    const h = agentHarness('lead');
    h.window.current = { ...h.window.current, mode: 'hidden' };
    const response = await h.call('GET', '/shot');
    expect(response.status).toBe(409);
    expect(errorCode(response)).toBe('hidden');
    expect(h.window.calls).toEqual([]);
  });

  it('shows a minimized window inactive, waits for a frame, captures, and minimizes it again', async () => {
    const h = agentHarness();
    h.window.current = { ...h.window.current, mode: 'minimized' };
    const response = await h.call('GET', '/shot');
    expect(response.status).toBe(200);
    expect(h.window.calls).toEqual(['showInactive', 'invalidate', 'capturePage', 'minimize']);
    expect(h.window.scripts[0]).toContain('requestAnimationFrame');
    expect(h.window.current.mode).toBe('minimized');
  });

  it('leaves the window alone when the user restored it during the shot', async () => {
    const h = agentHarness('lead');
    h.window.current = { ...h.window.current, mode: 'minimized' };
    const capture = h.window.capturePage.bind(h.window);
    h.window.capturePage = (rect) => {
      h.window.current = { ...h.window.current, focused: true };
      return capture(rect);
    };
    expect((await h.call('GET', '/shot')).status).toBe(200);
    expect(h.window.calls).not.toContain('minimize');
  });

  it('minimizes again even when the capture fails', async () => {
    const h = agentHarness();
    h.window.current = { ...h.window.current, mode: 'minimized' };
    h.window.capturePage = () =>
      Promise.reject(new Error('Current display surface not available for capture'));
    const response = await h.call('GET', '/shot');
    expect(response.status).toBe(503);
    expect(h.window.calls.at(-1)).toBe('minimize');
  });

  it('retries once after a new frame when the surface came back empty, then gives up with 503', async () => {
    const h = agentHarness();
    h.window.captures = [new Uint8Array(), fakePng(1440, 860)];
    expect((await h.call('GET', '/shot')).status).toBe(200);
    expect(h.window.calls).toEqual(['capturePage', 'invalidate', 'capturePage']);

    const empty = agentHarness();
    empty.window.captures = [new Uint8Array(), new Uint8Array()];
    const response = await empty.call('GET', '/shot');
    expect(response.status).toBe(503);
    expect(errorCode(response)).toBe('surface-unavailable');
  });

  it('cuts a clip, or the box of a selector without scrolling the page', async () => {
    const h = agentHarness();
    installPageFixture(h.door);
    await h.call('GET', '/shot', { query: { clip: '10,20,300,200' } });
    await h.call('GET', '/shot', { query: { selector: '.panel' } });
    expect(h.window.captureRects).toEqual([
      { x: 10, y: 20, width: 300, height: 200 },
      { x: 1, y: 11, width: 118, height: 68 },
    ]);
    expect(h.door.callsOf('DOM.scrollIntoViewIfNeeded')).toHaveLength(0);

    expect((await h.call('GET', '/shot', { query: { selector: '.nothing' } })).status).toBe(404);
    expect((await h.call('GET', '/shot', { query: { selector: 'bad(' } })).status).toBe(400);
  });

  it('refuses a clip that is not four numbers, and any format but png', async () => {
    const h = agentHarness();
    for (const clip of ['1,2,3', 'a,b,c,d', '0,0,0,10', '0,0,10,-1']) {
      expect([clip, (await h.call('GET', '/shot', { query: { clip } })).status]).toEqual([
        clip,
        400,
      ]);
    }
    expect((await h.call('GET', '/shot', { query: { format: 'jpeg' } })).status).toBe(400);
    expect(h.window.calls).toEqual([]);
  });

  it('shoots through Page.captureScreenshot while the viewport is emulated (amendment 8)', async () => {
    const h = agentHarness();
    installInputFixture(h.door);
    expect((await h.call('POST', '/viewport', { body: { phone: true }, ...A })).status).toBe(200);
    const response = await h.call('GET', '/shot');
    expect(sized(response)).toEqual({
      'x-css-width': '390',
      'x-css-height': '844',
      'x-scale': '3',
    });
    expect(h.window.calls).toEqual([]);
    expect(h.door.callsOf('Page.captureScreenshot')[0]?.params).toEqual({
      format: 'png',
      fromSurface: true,
    });

    await h.call('POST', '/viewport', { body: { reset: true }, ...A });
    await h.call('GET', '/shot');
    expect(h.window.calls).toEqual(['capturePage']);
  });
});
