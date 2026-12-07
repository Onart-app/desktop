import { waitFor } from '@onart/contracts/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { installInputFixture, installPageFixture } from '../testing/cdp-fixtures.ts';
import { fakeAgentWindow, fakeDebugger } from '../testing/fakes-agent.ts';
import { fakeLog } from '../testing/fakes-log.ts';
import { startAgentServer } from './index.ts';

import type { FakeAgentWindow, FakeDebugger } from '../testing/fakes-agent.ts';
import type { AgentServer, AgentServerOptions } from './index.ts';

const TOKEN = 't'.repeat(48);
const OWNER = 'o'.repeat(48);

const running: AgentServer[] = [];

const start = async (
  extra: Partial<AgentServerOptions> = {},
  tier: 'lead' | 'agent' = 'agent',
): Promise<{ server: AgentServer; window: FakeAgentWindow; door: FakeDebugger; url: string }> => {
  const window = fakeAgentWindow();
  const door = fakeDebugger();
  installPageFixture(door);
  installInputFixture(door);
  const server = await startAgentServer({
    identity: {
      tier,
      name: tier === 'lead' ? 'lead' : 'a1',
      slot: tier === 'lead' ? 0 : 1,
      dataDir: 'E:\\scratch\\data',
      build: 'dev',
      studioUrl: () => 'http://127.0.0.1:9271',
    },
    port: 0,
    token: TOKEN,
    sessionLives: () => Promise.resolve(false),
    window,
    debugger: door,
    evalContext: { answer: 42 },
    readLog: () => Promise.resolve('log text'),
    ...(tier === 'lead' ? { ownerToken: OWNER } : {}),
    ...extra,
  });
  running.push(server);
  return { server, window, door, url: `http://127.0.0.1:${String(server.port)}` };
};

const call = async (
  url: string,
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown } = {},
): Promise<{ status: number; json: Record<string, unknown> }> => {
  const response = await fetch(`${url}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'x-onart-agent-token': TOKEN, 'x-onart-agent': 'tester', ...init.headers },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return { status: response.status, json: (await response.json()) as Record<string, unknown> };
};

afterEach(async () => {
  await Promise.all(running.splice(0).map((server) => server.stop()));
});

describe('startAgentServer', () => {
  it('serves /health with the port it really bound, over the fakes', async () => {
    const { server, url } = await start();
    const answer = await call(url, '/health', { headers: { 'x-onart-agent-token': '' } });
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      ok: true,
      name: 'a1',
      tier: 'agent',
      agentPort: server.port,
      windowState: 'visible',
    });
  });

  it('runs page code and main code over real HTTP, and takes the lease', async () => {
    const { url, window } = await start();
    window.onScript = () => Promise.resolve(JSON.stringify({ t: 'value', v: 'Onart' }));
    const page = await call(url, '/eval', {
      method: 'POST',
      body: { code: 'return document.title' },
    });
    expect(page.json).toMatchObject({ ok: true, value: 'Onart' });
    const main = await call(url, '/eval-main', {
      method: 'POST',
      body: { code: 'return ctx.answer' },
    });
    expect(main.json).toMatchObject({ ok: true, value: 42 });
    const other = await call(url, '/eval', {
      method: 'POST',
      headers: { 'x-onart-agent': 'other' },
      body: { code: 'return 1' },
    });
    expect(other.status).toBe(423);
  });

  it("is the user's window: look routes work, acting ones are 403, quit needs the owner token", async () => {
    const { url, window } = await start({}, 'lead');
    const shot = await fetch(`${url}/shot`, { headers: { 'x-onart-agent-token': TOKEN } });
    expect(shot.status).toBe(200);
    // the shot's own paint wait is the one script a look route runs; a refused act runs none
    const afterShot = window.scripts.length;
    expect((await call(url, '/eval', { method: 'POST', body: { code: 'return 1' } })).status).toBe(
      403,
    );
    const quit = await call(url, '/quit', { method: 'POST' });
    expect([quit.status, (quit.json.error as { code: string }).code]).toEqual([403, 'owner-token']);
    expect(window.scripts).toHaveLength(afterShot);
    expect(
      (await call(url, '/quit', { method: 'POST', headers: { 'x-onart-agent-owner': OWNER } }))
        .status,
    ).toBe(200);
  });

  it("is the user's window: a shot is refused with CONFLICT «anonymous» over HTTP while his session lives", async () => {
    const { url, window, door } = await start(
      { sessionLives: () => Promise.resolve(true) },
      'lead',
    );

    const shot = await fetch(`${url}/shot`, { headers: { 'x-onart-agent-token': TOKEN } });

    expect(shot.status).toBe(409);
    expect(await shot.json()).toMatchObject({
      ok: false,
      error: { code: 'CONFLICT', details: { reason: 'anonymous' } },
    });
    expect(window.calls).toEqual([]);
    // the debugger attaches at start; no picture was taken
    expect(door.calls.map((entry) => entry.method)).not.toContain('Page.captureScreenshot');
  });

  it('writes its refusals to the shell log as warnings, and never the token', async () => {
    const log = fakeLog();
    const { url } = await start({ log }, 'lead');
    await call(url, '/eval', { method: 'POST', body: { code: 'return 1' } });
    await fetch(`${url}/logs`, { headers: { 'x-onart-agent-token': 'wrong' } });
    expect(log.lines.map((line) => [line.level, line.msg, line.fields?.status])).toEqual([
      ['warn', 'agent-api-refused', 403],
      ['warn', 'agent-api-refused', 401],
    ]);
    expect(log.lines[0]?.fields).toMatchObject({
      method: 'POST',
      path: '/eval',
      caller: 'tester',
    });
    expect(JSON.stringify(log.lines)).not.toContain(TOKEN);
  });

  it('attaches the debugger at start so the console ring sees what the page says from then on', async () => {
    const { url, door } = await start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(door.attachCalls).toBe(1);
    door.emit('Runtime.consoleAPICalled', {
      type: 'error',
      args: [{ type: 'string', value: 'boom' }],
    });
    door.emit('Runtime.consoleAPICalled', {
      type: 'log',
      args: [{ type: 'string', value: 'fine' }],
    });
    const consoleLog = await call(url, '/console?level=error');
    expect(consoleLog.json).toMatchObject({ entries: [{ level: 'error', text: 'boom' }] });
    // An error in the console is also a shell event.
    const events = await call(url, '/events');
    expect(
      (events.json.events as { type: string; detail?: { text: string } }[]).filter(
        (e) => e.type === 'console-error',
      ),
    ).toMatchObject([{ detail: { text: 'boom' } }]);
  });

  it('forgets the emulation when the debugger goes away', async () => {
    const { url, door } = await start();
    await call(url, '/viewport', { method: 'POST', body: { phone: true } });
    door.lose('target closed');
    const shot = await fetch(`${url}/shot`, { headers: { 'x-onart-agent-token': TOKEN } });
    // No longer emulated: the window capture answers (1440 x 860 at scale 1), not Page.captureScreenshot.
    expect(shot.headers.get('x-scale')).toBe('1');
    expect(door.callsOf('Page.captureScreenshot')).toHaveLength(0);
  });

  it('emulates the size the window could not be given, from the start, and shoots through the protocol', async () => {
    const { url, door, window } = await start({ emulate: { width: 2560, height: 1440 } });
    await waitFor(
      () => door.callsOf('Emulation.setDeviceMetricsOverride').length > 0,
      'the emulation call',
    );
    expect(door.callsOf('Emulation.setDeviceMetricsOverride')).toMatchObject([
      { params: { width: 2560, height: 1440, deviceScaleFactor: 1, mobile: false } },
    ]);
    expect(window.sizes).toEqual([]);
    const shot = await fetch(`${url}/shot`, { headers: { 'x-onart-agent-token': TOKEN } });
    expect(shot.status).toBe(200);
    expect(door.callsOf('Page.captureScreenshot')).toHaveLength(1);
  });

  it('emulates nothing when the shell asked for no emulation', async () => {
    const { door } = await start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(door.callsOf('Emulation.setDeviceMetricsOverride')).toHaveLength(0);
  });

  it('records an emulation that failed as an event, and still serves', async () => {
    const window = fakeAgentWindow();
    const door = fakeDebugger();
    installPageFixture(door);
    door.answerWith('Emulation.setDeviceMetricsOverride', () => {
      throw new Error('no');
    });
    const server = await startAgentServer({
      identity: {
        tier: 'agent',
        name: 'a1',
        slot: 1,
        dataDir: 'E:\\scratch\\data',
        build: 'dev',
        studioUrl: () => 'http://127.0.0.1:9271',
      },
      port: 0,
      token: TOKEN,
      sessionLives: () => Promise.resolve(false),
      window,
      debugger: door,
      emulate: { width: 2560, height: 1440 },
      evalContext: {},
    });
    running.push(server);
    const eventsOf = () => call(`http://127.0.0.1:${String(server.port)}`, '/events');
    await waitFor(
      async () => ((await eventsOf()).json.events as unknown[]).length > 0,
      'the failed emulation event',
    );
    expect((await eventsOf()).json.events).toMatchObject([
      { type: 'emulate-failed', detail: { text: 'no' } },
    ]);
  });

  it('starts and serves while the protocol does not answer yet (the page loads only after the start)', async () => {
    const door: FakeDebugger = fakeDebugger();
    const silent = { ...door, send: () => new Promise<unknown>(() => undefined) };
    const server = await startAgentServer({
      identity: {
        tier: 'agent',
        name: 'a1',
        slot: 1,
        dataDir: 'E:\\scratch\\data',
        build: 'dev',
        studioUrl: () => 'http://127.0.0.1:9271',
      },
      port: 0,
      token: TOKEN,
      sessionLives: () => Promise.resolve(false),
      window: fakeAgentWindow(),
      debugger: silent,
      emulate: { width: 2560, height: 1440 },
      evalContext: {},
    });
    running.push(server);
    const health = await fetch(`http://127.0.0.1:${String(server.port)}/health`);
    expect(health.status).toBe(200);
  });

  it('puts what the shell records into /events', async () => {
    const { server, url } = await start();
    server.record({ type: 'studio-down', detail: { why: 'health probe' } });
    const events = await call(url, '/events');
    expect(events.json.events).toMatchObject([
      { type: 'studio-down', detail: { why: 'health probe' } },
    ]);
  });

  it('knows when the last authorized request came', async () => {
    const { server, url } = await start();
    expect(server.lastRequestAt()).toBe(0);
    await call(url, '/logs');
    expect(server.lastRequestAt()).toBeGreaterThan(0);
  });

  it('stop closes the port at once, even with a long poll open, and detaches the debugger', async () => {
    const { server, url, door } = await start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const poll = call(url, '/events?since=999&wait=30').catch(() => 'closed');
    await new Promise((resolve) => setTimeout(resolve, 20));
    await server.stop();
    await poll;
    expect(door.isAttached()).toBe(false);
    await expect(fetch(`${url}/health`)).rejects.toThrow();
    running.length = 0;
  });
});

describe('startAgentServer refuses unsafe options', () => {
  const refuse = async (extra: Partial<AgentServerOptions>): Promise<string> => {
    try {
      await start(extra);
    } catch (error) {
      return (error as Error).message;
    }
    return '';
  };

  it('a short token, a port outside 0-65535, and the 9223-9232 range', async () => {
    expect(await refuse({ token: 'short' })).toContain('token');
    expect(await refuse({ port: 70_000 })).toContain('not a port');
    expect(await refuse({ port: -1 })).toContain('not a port');
    expect(await refuse({ port: 1.5 })).toContain('not a port');
    for (const port of [9223, 9227, 9232]) expect(await refuse({ port })).toContain('reserved');
  });

  it('an owner token that is short or the same as the token', async () => {
    expect(await refuse({ ownerToken: 'short' })).toContain('owner token');
    expect(await refuse({ ownerToken: TOKEN })).toContain('owner token');
  });

  it('a port that is already taken', async () => {
    const first = await start();
    const message = await refuse({ port: first.server.port });
    expect(message).toMatch(/EADDRINUSE/);
  });
});
