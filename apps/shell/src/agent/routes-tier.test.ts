import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  agentHarness,
  bodyJson,
  errorCode,
  pageThatRuns,
  READY,
} from '../testing/agent-harness.ts';
import {
  installInputFixture,
  installMetricsFixture,
  installPageFixture,
} from '../testing/cdp-fixtures.ts';
import { QUIT_DELAY_MS } from './handlers-page.ts';
import { ROUTES } from './routes.ts';

import type { AgentHarness } from '../testing/agent-harness.ts';

afterEach(() => {
  vi.useRealTimers();
});

const A = { caller: 'a1' };

/** A request body for each route that takes one, valid for the agent tier. */
const BODIES: Readonly<Record<string, unknown>> = {
  '/eval': { code: 'return 1' },
  '/eval-main': { code: 'return 1' },
  '/navigate': { hash: '#/kit' },
  '/window': { at: 'away' },
  '/input': { action: 'key', key: 'Enter' },
  '/viewport': { reset: true },
  '/cdp': { method: 'Page.enable' },
};

const ACTING = ROUTES.filter((route) => route.access === 'act');
const OWNER = ROUTES.filter((route) => route.access === 'owner');
const LOOK = ROUTES.filter((route) => route.access === 'look' || route.access === 'public');

/** Nothing happened to the page, the window, the process or the lease. */
const untouched = (h: AgentHarness): void => {
  expect(h.window.calls).toEqual([]);
  expect(h.window.scripts).toEqual([]);
  expect(h.window.quits).toBe(0);
  expect(h.door.calls).toEqual([]);
  expect(h.door.attachCalls).toBe(0);
  expect(h.rt.lease.holder()).toBeUndefined();
};

describe('the tier table', () => {
  it('lists every route once, so a new one cannot skip the table', () => {
    const keys = ROUTES.map((route) => `${route.method} ${route.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(ACTING.length + OWNER.length + LOOK.length + 1).toBe(ROUTES.length); // + DELETE /lease
  });

  it("the user's window refuses every acting route, owner token or not, and touches nothing", async () => {
    for (const route of ACTING) {
      const h = agentHarness('lead');
      for (const owner of [false, true]) {
        const response = await h.call(route.method, route.path, {
          body: BODIES[route.path],
          caller: 'main',
          owner,
        });
        expect([route.path, response.status, errorCode(response)]).toEqual([
          route.path,
          403,
          'tier',
        ]);
      }
      untouched(h);
    }
  });

  it("the user's window refuses every owner route without the owner token and touches nothing", async () => {
    for (const route of OWNER) {
      const h = agentHarness('lead');
      const response = await h.call(route.method, route.path, { caller: 'main' });
      expect([route.path, response.status, errorCode(response)]).toEqual([
        route.path,
        403,
        'owner-token',
      ]);
      untouched(h);
    }
  });

  it("the user's window quits with the owner token (and only after the answer)", async () => {
    vi.useFakeTimers();
    const h = agentHarness('lead');
    const response = await h.call('POST', '/quit', { caller: 'main', owner: true });
    expect(response.status).toBe(200);
    expect(h.window.quits).toBe(0);
    await vi.advanceTimersByTimeAsync(QUIT_DELAY_MS);
    expect(h.window.quits).toBe(1);
  });

  it("the user's window reloads with the owner token", async () => {
    const h = agentHarness('lead');
    h.window.onReload = () => {
      h.window.fire({ kind: 'load', url: 'http://127.0.0.1:9240/' });
    };
    h.window.onScript = () => Promise.resolve(READY);
    const response = await h.call('POST', '/reload', { caller: 'main', owner: true });
    expect(bodyJson(response)).toMatchObject({ ok: true, reloaded: true });
    expect(h.window.calls).toContain('reload');
  });

  it("the user's window answers every look route, with no caller name", async () => {
    for (const route of LOOK) {
      const h = agentHarness('lead');
      installPageFixture(h.door);
      installMetricsFixture(h.door);
      const body = route.path === '/inspect' ? { selector: '.panel' } : undefined;
      const response = await h.call(route.method, route.path, { body });
      expect([route.path, response.status]).toEqual([route.path, 200]);
    }
  });

  it('an agent instance answers every acting route', async () => {
    const h = agentHarness('agent');
    installPageFixture(h.door);
    installInputFixture(h.door);
    pageThatRuns(h, { location: { hash: '', href: 'http://127.0.0.1:9271/' } });
    for (const route of ACTING) {
      const response = await h.call(route.method, route.path, { body: BODIES[route.path], ...A });
      expect([route.path, response.status]).toEqual([route.path, 200]);
    }
  });

  it('answers 404 for an unknown path and for a known path with another method', async () => {
    const h = agentHarness();
    expect((await h.call('GET', '/nope')).status).toBe(404);
    expect((await h.call('GET', '/eval', A)).status).toBe(404);
    expect((await h.call('POST', '/health', A)).status).toBe(404);
  });
});

describe('the caller name', () => {
  it('every acting and owner route refuses a request without x-onart-agent (amendment 13) and takes no lease', async () => {
    for (const route of [...ACTING, ...OWNER]) {
      const h = agentHarness('agent');
      const response = await h.call(route.method, route.path, {
        body: BODIES[route.path],
        owner: true,
      });
      expect([route.path, response.status, errorCode(response)]).toEqual([
        route.path,
        400,
        'caller-required',
      ]);
      untouched(h);
    }
  });

  it('refuses a name that is not letters, digits, dot, dash or underscore', async () => {
    const h = agentHarness();
    for (const caller of ['a b', 'x'.repeat(41), 'ü', 'a/b']) {
      const response = await h.call('POST', '/eval', { body: BODIES['/eval'], caller });
      expect([caller, errorCode(response)]).toEqual([caller, 'bad-caller']);
    }
    expect(h.window.scripts).toEqual([]);
  });

  it('lets a look route through without a name, as anon on the strip', async () => {
    const h = agentHarness();
    await h.call('GET', '/logs');
    expect(h.window.activity).toMatchObject([{ name: 'anon', call: 'GET /logs' }]);
  });
});

describe('the lease', () => {
  it('answers 423 with the holder and Retry-After to another caller, and lets reads through', async () => {
    const h = agentHarness();
    pageThatRuns(h);
    expect(
      (await h.call('POST', '/eval', { body: { code: 'return 1' }, caller: 'a1' })).status,
    ).toBe(200);

    h.advance(6_000);
    const busy = await h.call('POST', '/eval', { body: { code: 'return 2' }, caller: 'a2' });
    expect(busy.status).toBe(423);
    expect(bodyJson(busy)).toMatchObject({
      ok: false,
      error: { code: 'busy', holder: 'a1', ttlSec: 14 },
    });
    expect(busy.headers).toEqual({ 'retry-after': '14' });

    // Reads never take the lease; a name-less one is fine.
    expect((await h.call('GET', '/logs', { caller: 'a2' })).status).toBe(200);
    expect((await h.call('GET', '/health')).status).toBe(200);
    // The holder renews with each request.
    expect(
      (await h.call('POST', '/eval', { body: { code: 'return 3' }, caller: 'a1' })).status,
    ).toBe(200);
  });

  it('frees it after 20 s without the holder, or when the holder gives it back', async () => {
    const h = agentHarness();
    pageThatRuns(h);
    await h.call('POST', '/eval', { body: { code: 'return 1' }, caller: 'a1' });
    h.advance(20_000);
    expect(
      (await h.call('POST', '/eval', { body: { code: 'return 2' }, caller: 'a2' })).status,
    ).toBe(200);

    expect(bodyJson(await h.call('DELETE', '/lease', { caller: 'a1' }))).toMatchObject({
      released: false,
    });
    expect(bodyJson(await h.call('DELETE', '/lease', { caller: 'a2' }))).toMatchObject({
      released: true,
    });
    expect(
      (await h.call('POST', '/eval', { body: { code: 'return 3' }, caller: 'a1' })).status,
    ).toBe(200);
  });

  it('does not run the handler of a refused caller', async () => {
    const h = agentHarness();
    pageThatRuns(h);
    await h.call('POST', '/navigate', { body: { hash: '#/a' }, caller: 'a1' });
    const scripts = h.window.scripts.length;
    await h.call('POST', '/input', { body: { action: 'key', key: 'Enter' }, caller: 'a2' });
    await h.call('POST', '/quit', { caller: 'a2' });
    expect(h.window.scripts).toHaveLength(scripts);
    expect(h.door.callsOf('Input.dispatchKeyEvent')).toHaveLength(0);
  });
});

describe('activity', () => {
  it('tells the strip and the events ring about each request except /health', async () => {
    const h = agentHarness();
    pageThatRuns(h);
    await h.call('GET', '/health');
    await h.call('POST', '/eval', { body: { code: 'return 1' }, caller: 'a1' });
    await h.call('GET', '/events', { caller: 'a2' });
    expect(h.window.activity).toMatchObject([
      { name: 'a1', ttlSec: 20, call: 'POST /eval' },
      { name: 'a2', ttlSec: 20, call: 'GET /events' },
    ]);
    const { events } = bodyJson(await h.call('GET', '/events')) as {
      events: { type: string; detail: unknown }[];
    };
    // The long-poll of /events would flood its own ring, so only /eval is in it.
    expect(
      events.filter((event) => event.type === 'agent-activity').map((event) => event.detail),
    ).toEqual([{ name: 'a1', call: 'POST /eval' }]);
  });
});
