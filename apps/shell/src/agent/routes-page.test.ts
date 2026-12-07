import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  agentHarness,
  bodyJson,
  errorCode,
  NOT_READY,
  pageThatRuns,
  READY,
} from '../testing/agent-harness.ts';
import { QUIT_DELAY_MS, RELOAD_TIMEOUT_MS } from './handlers-page.ts';

afterEach(() => {
  vi.useRealTimers();
});

const A = { caller: 'a1' };

describe('eval', () => {
  it('runs the code in the page and returns the value', async () => {
    const h = agentHarness();
    pageThatRuns(h, { title: 'Onart' });
    expect(
      bodyJson(await h.call('POST', '/eval', { body: { code: 'return title' }, ...A })),
    ).toEqual({
      ok: true,
      mode: 'body',
      type: 'value',
      value: 'Onart',
    });
    expect(
      bodyJson(
        await h.call('POST', '/eval', { body: { code: 'title.length', mode: 'expression' }, ...A }),
      ),
    ).toMatchObject({
      type: 'value',
      value: 5,
    });
  });

  it('says `undefined` when the code returns nothing, and serializes BigInt and cycles', async () => {
    const h = agentHarness();
    pageThatRuns(h);
    expect(
      bodyJson(await h.call('POST', '/eval', { body: { code: 'const x = 1' }, ...A })),
    ).toEqual({
      ok: true,
      mode: 'body',
      type: 'undefined',
    });
    const answer = await h.call('POST', '/eval', {
      body: { code: 'const o = { n: 5n }; o.o = o; return o' },
      ...A,
    });
    expect(bodyJson(answer)).toMatchObject({ value: { n: '5n', o: '[Circular]' } });
  });

  it('answers a thrown error as ok: false, code "threw", with name and message', async () => {
    const h = agentHarness();
    pageThatRuns(h);
    const response = await h.call('POST', '/eval', {
      body: { code: 'throw new RangeError("deep")' },
      ...A,
    });
    expect(response.status).toBe(200);
    expect(bodyJson(response)).toMatchObject({
      ok: false,
      error: { code: 'threw', name: 'RangeError', message: 'deep' },
    });
  });

  it('refuses a bad body with 400', async () => {
    const h = agentHarness();
    for (const body of [
      undefined,
      'return 1',
      { code: '' },
      { code: 5 },
      { code: 'x', mode: 'fn' },
      { code: 'x', timeoutMs: 5 },
      { code: 'x', timeoutMs: 61_000 },
    ]) {
      const response = await h.call('POST', '/eval', { body, ...A });
      expect([body, response.status]).toEqual([body, 400]);
    }
    expect(h.window.scripts).toEqual([]);
  });

  it('gives up on a call that never settles (a navigation swallowed it), 504, and frees the lease', async () => {
    vi.useFakeTimers();
    const h = agentHarness('agent', { realClock: true });
    h.window.onScript = () => new Promise(() => undefined);
    const pending = h.call('POST', '/eval', {
      body: { code: 'return 1', timeoutMs: 2000 },
      caller: 'a1',
    });
    await vi.advanceTimersByTimeAsync(2000);
    const response = await pending;
    expect(response.status).toBe(504);
    expect(errorCode(response)).toBe('timeout');
    expect(h.rt.lease.holder()).toBeUndefined();

    // Another caller is not locked out for the 20 s.
    h.window.onScript = () => Promise.resolve(JSON.stringify({ t: 'value', v: 1 }));
    expect(
      (await h.call('POST', '/eval', { body: { code: 'return 1' }, caller: 'a2' })).status,
    ).toBe(200);
  });
});

describe('eval-main', () => {
  it('runs in main with ctx', async () => {
    const h = agentHarness();
    expect(
      bodyJson(
        await h.call('POST', '/eval-main', { body: { code: 'return ctx.answer * 2' }, ...A }),
      ),
    ).toMatchObject({
      ok: true,
      type: 'value',
      value: 84,
    });
    expect(
      bodyJson(
        await h.call('POST', '/eval-main', { body: { code: 'throw new Error("no")' }, ...A }),
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'threw', message: 'no' },
    });
  });

  it('times out on a promise that never settles and frees the lease', async () => {
    vi.useFakeTimers();
    const h = agentHarness('agent', { realClock: true });
    const pending = h.call('POST', '/eval-main', {
      body: { code: 'await new Promise(() => {})', timeoutMs: 1000 },
      ...A,
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect((await pending).status).toBe(504);
    expect(h.rt.lease.holder()).toBeUndefined();
  });
});

describe('window (rig show / hide)', () => {
  it('centres the window on the primary display and shows it without the focus', async () => {
    const h = agentHarness();
    h.window.screens = {
      all: [
        { x: 0, y: 0, width: 1920, height: 1080 },
        { x: 1920, y: 0, width: 2560, height: 1440 },
      ],
      primary: { x: 0, y: 0, width: 1920, height: 1080 },
    };
    const answer = bodyJson(await h.call('POST', '/window', { body: { at: 'center' }, ...A }));
    // The fake window is 1440 x 900: (1920 - 1440) / 2 and (1080 - 900) / 2.
    expect(answer).toMatchObject({ ok: true, at: 'center', x: 240, y: 90 });
    expect(h.window.moves).toEqual([{ x: 240, y: 90 }]);
    expect(h.window.calls).toEqual(['moveTo', 'showInactive']);
    expect(h.window.current.focused).toBe(false);
  });

  it('centres on a primary display that is not at the origin, and never above or left of it', async () => {
    const h = agentHarness();
    h.window.screens = {
      all: [
        { x: -1280, y: 100, width: 1280, height: 720 },
        { x: 0, y: 0, width: 1920, height: 1080 },
      ],
      primary: { x: -1280, y: 100, width: 1280, height: 720 },
    };
    await h.call('POST', '/window', { body: {}, ...A });
    // The window (1440 x 900) is larger than the display: its corner is the display's corner.
    expect(h.window.moves).toEqual([{ x: -1280, y: 100 }]);
  });

  it('puts the window back past the virtual screen, as an instance starts, and shows nothing', async () => {
    const h = agentHarness();
    h.window.screens = {
      all: [
        { x: 0, y: 0, width: 1920, height: 1080 },
        { x: 1920, y: 0, width: 2560, height: 1440 },
      ],
      primary: { x: 0, y: 0, width: 1920, height: 1080 },
    };
    const answer = bodyJson(await h.call('POST', '/window', { body: { at: 'away' }, ...A }));
    expect(answer).toMatchObject({ ok: true, at: 'away', x: 4480, y: 0 });
    expect(h.window.calls).toEqual(['moveTo']);
  });

  it('shows by default and refuses an unknown place', async () => {
    const h = agentHarness();
    expect((await h.call('POST', '/window', { ...A })).status).toBe(200);
    expect(h.window.calls).toEqual(['moveTo', 'showInactive']);
    const bad = await h.call('POST', '/window', { body: { at: 'left' }, ...A });
    expect(bad.status).toBe(400);
    expect(h.window.moves).toHaveLength(1);
  });
});

describe('navigate', () => {
  it('sets location.hash through a script with the hash as a JSON string', async () => {
    const h = agentHarness();
    const location = { hash: '', href: 'http://127.0.0.1:9271/' };
    pageThatRuns(h, { location });
    const answer = bodyJson(
      await h.call('POST', '/navigate', { body: { hash: '#/kit?x="1"' }, ...A }),
    );
    expect(answer).toMatchObject({ ok: true, hash: '#/kit?x="1"' });
    expect(location.hash).toBe('#/kit?x="1"');
  });

  it('refuses an empty hash and control characters', async () => {
    const h = agentHarness();
    for (const hash of ['', '#/a\nb', 5]) {
      expect((await h.call('POST', '/navigate', { body: { hash }, ...A })).status).toBe(400);
    }
    expect(h.window.scripts).toEqual([]);
  });
});

describe('reload', () => {
  it('reloads, waits for the load event and then the DOM ready marker', async () => {
    vi.useFakeTimers();
    const h = agentHarness('agent', { realClock: true });
    let polls = 0;
    h.window.onReload = () => {
      h.window.fire({ kind: 'load', url: 'http://127.0.0.1:9271/' });
    };
    h.window.onScript = () => {
      polls += 1;
      return Promise.resolve(polls < 3 ? NOT_READY : READY);
    };
    const pending = h.call('POST', '/reload', A);
    await vi.advanceTimersByTimeAsync(500);
    const answer = bodyJson(await pending);
    expect(answer).toMatchObject({ ok: true, reloaded: true });
    expect(polls).toBe(3);
    expect(h.window.scripts[0]).toContain('data-onart-ready');
  });

  it('does not take a load event from before the reload for the new one', async () => {
    vi.useFakeTimers();
    const h = agentHarness('agent', { realClock: true });
    h.window.fire({ kind: 'load', url: 'http://127.0.0.1:9271/' });
    h.window.onScript = () => Promise.resolve(READY);
    const pending = h.call('POST', '/reload', A);
    await vi.advanceTimersByTimeAsync(RELOAD_TIMEOUT_MS);
    const response = await pending;
    expect(response.status).toBe(504);
    expect(bodyJson(response)).toMatchObject({ error: { code: 'reload-timeout', loaded: false } });
  });

  it('answers 504 with loaded: true when the marker never shows', async () => {
    vi.useFakeTimers();
    const h = agentHarness('agent', { realClock: true });
    h.window.onReload = () => {
      h.window.fire({ kind: 'load', url: 'http://127.0.0.1:9271/' });
    };
    h.window.onScript = () => Promise.resolve(NOT_READY);
    const pending = h.call('POST', '/reload', A);
    await vi.advanceTimersByTimeAsync(RELOAD_TIMEOUT_MS + 200);
    const response = await pending;
    expect(response.status).toBe(504);
    expect(bodyJson(response)).toMatchObject({ error: { code: 'reload-timeout', loaded: true } });
  });

  it('survives a poll that never settles because the page is still navigating', async () => {
    vi.useFakeTimers();
    const h = agentHarness('agent', { realClock: true });
    h.window.onReload = () => {
      h.window.fire({ kind: 'load', url: 'http://127.0.0.1:9271/' });
    };
    h.window.onScript = () => new Promise(() => undefined);
    const pending = h.call('POST', '/reload', A);
    await vi.advanceTimersByTimeAsync(RELOAD_TIMEOUT_MS + 200);
    expect((await pending).status).toBe(504);
  });
});

describe('quit', () => {
  it('answers first and asks for the orderly quit after 150 ms', async () => {
    vi.useFakeTimers();
    const h = agentHarness();
    const response = await h.call('POST', '/quit', A);
    expect(bodyJson(response)).toMatchObject({ ok: true, quitting: true });
    expect(h.window.quits).toBe(0);
    await vi.advanceTimersByTimeAsync(QUIT_DELAY_MS - 1);
    expect(h.window.quits).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.window.quits).toBe(1);
  });
});
