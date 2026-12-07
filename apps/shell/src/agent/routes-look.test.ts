import { afterEach, describe, expect, it, vi } from 'vitest';

import { agentHarness, bodyJson, errorCode } from '../testing/agent-harness.ts';
import { installMetricsFixture } from '../testing/cdp-fixtures.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('health, logs, events, console, metrics', () => {
  it('health says who the instance is', async () => {
    const h = agentHarness();
    expect(bodyJson(await h.call('GET', '/health'))).toMatchObject({
      ok: true,
      name: 'a1',
      slot: 1,
      tier: 'agent',
      agentPort: 9261,
      studioUrl: 'http://127.0.0.1:9271',
      build: 'dev',
      uptimeSec: 5,
      windowState: 'visible',
    });
  });

  it('logs reads fixed files of the data dir, never a path from the request', async () => {
    const h = agentHarness();
    const answer = bodyJson(
      await h.call('GET', '/logs', { query: { source: 'engine', lines: '50' } }),
    );
    expect(answer).toMatchObject({ ok: true, source: 'engine', text: 'line one\nline two' });
    expect(h.logsRead).toEqual([expect.stringMatching(/data[\\/]logs[\\/]engine\.log$/)]);

    for (const source of ['../../secret', 'C:\\Windows\\win.ini', 'studio.log', '']) {
      const response = await h.call('GET', '/logs', { query: { source } });
      if (source === '') expect(response.status).toBe(200);
      else expect([source, response.status]).toEqual([source, 400]);
    }
    expect(h.logsRead).toHaveLength(2);
    expect((await h.call('GET', '/logs', { query: { lines: '0' } })).status).toBe(400);
    expect((await h.call('GET', '/logs', { query: { lines: '9999' } })).status).toBe(400);
    expect((await h.call('GET', '/logs', { query: { lines: 'abc' } })).status).toBe(400);
  });

  it('events answers the page events after `since`', async () => {
    const h = agentHarness();
    h.window.fire({ kind: 'load', url: 'http://127.0.0.1:9271/' });
    h.window.fire({ kind: 'render-gone', reason: 'crashed' });
    const all = bodyJson(await h.call('GET', '/events')) as {
      seq: number;
      events: { type: string; seq: number }[];
    };
    expect(all.events.map((event) => event.type)).toEqual(['load', 'render-gone']);
    const later = bodyJson(
      await h.call('GET', '/events', { query: { since: String(all.events[0]?.seq) } }),
    ) as {
      events: { type: string }[];
    };
    expect(later.events.map((event) => event.type)).toEqual(['render-gone']);
    expect((await h.call('GET', '/events', { query: { since: '-1' } })).status).toBe(400);
    expect((await h.call('GET', '/events', { query: { wait: '31' } })).status).toBe(400);
  });

  it('events long-polls for `wait` seconds', async () => {
    vi.useFakeTimers();
    const h = agentHarness();
    const pending = h.call('GET', '/events', { query: { wait: '10' } });
    h.window.fire({ kind: 'unresponsive' });
    const answer = bodyJson(await pending) as { events: { type: string }[] };
    expect(answer.events.map((event) => event.type)).toEqual(['unresponsive']);
  });

  it('console filters from `level` up and reports a gap', async () => {
    const h = agentHarness();
    h.rt.console.push({ level: 'log', text: 'hi' });
    h.rt.console.push({ level: 'warning', text: '[Vue warn]: x' });
    h.rt.console.push({ level: 'error', text: 'boom' });
    const warn = bodyJson(await h.call('GET', '/console', { query: { level: 'warning' } })) as {
      entries: { text: string }[];
    };
    expect(warn.entries.map((entry) => entry.text)).toEqual(['[Vue warn]: x', 'boom']);
    const err = bodyJson(
      await h.call('GET', '/console', { query: { level: 'error', since: '1' } }),
    ) as { entries: unknown[] };
    expect(err.entries).toHaveLength(1);
    expect((await h.call('GET', '/console', { query: { level: 'loud' } })).status).toBe(400);
  });

  it('metrics reads through the protocol and maps a failed attach to 503', async () => {
    const h = agentHarness();
    installMetricsFixture(h.door);
    expect(bodyJson(await h.call('GET', '/metrics'))).toMatchObject({
      ok: true,
      viewport: { width: 1440 },
      route: { hash: '#/kit' },
    });

    const blocked = agentHarness();
    blocked.door.attachFails = 'Another debugger is already attached to the target';
    const response = await blocked.call('GET', '/metrics');
    expect(response.status).toBe(503);
    expect(errorCode(response)).toBe('cdp-unavailable');
  });
});
