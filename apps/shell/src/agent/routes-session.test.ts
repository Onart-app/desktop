import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { agentHarness, bodyJson, errorCode } from '../testing/agent-harness.ts';
import { ROUTES } from './routes.ts';

import type { AgentHarness } from '../testing/agent-harness.ts';

const READING = ROUTES.filter((route) => route.readsWindow === true);

/** Nothing reached the page, the debugger or the strip: the refusal came before any of it. */
const untouched = (h: AgentHarness): void => {
  expect(h.window.calls).toEqual([]);
  expect(h.window.scripts).toEqual([]);
  expect(h.window.activity).toEqual([]);
  expect(h.door.calls).toEqual([]);
  expect(h.door.attachCalls).toBe(0);
};

describe("the user's window while his anonymous session lives", () => {
  it('names the routes that read what the window shows: pixels, text, console and the events with its errors', () => {
    expect(READING.map((route) => `${route.method} ${route.path}`)).toEqual([
      'GET /shot',
      'POST /inspect',
      'GET /console',
      'GET /metrics',
      'GET /events',
    ]);
  });

  it.each(READING.map((route) => [`${route.method} ${route.path}`, route] as const))(
    'refuses %s with CONFLICT «anonymous» and touches nothing',
    async (_name, route) => {
      const h = agentHarness('lead');
      h.session.lives = true;

      const response = await h.call(route.method, route.path, { body: { selector: 'body' } });

      expect(response.status).toBe(409);
      expect(errorCode(response)).toBe('CONFLICT');
      expect(bodyJson(response).error).toMatchObject({ details: { reason: 'anonymous' } });
      untouched(h);
    },
  );

  it('refuses the answer of a long poll a session started under', async () => {
    const h = agentHarness('lead');
    const poll = h.call('GET', '/events', { query: { wait: '30' } });
    await waitFor(() => h.session.asked === 1, 'the door to ask about the session');

    h.session.lives = true;
    h.rt.events.push({ type: 'console-error', detail: { text: 'a line of the session' } });

    const response = await poll;
    expect(response.status).toBe(409);
    expect(String(response.body)).not.toContain('a line of the session');
  });

  it('answers the same routes once no session lives', async () => {
    const h = agentHarness('lead');

    expect((await h.call('GET', '/console')).status).toBe(200);
    expect((await h.call('GET', '/events')).status).toBe(200);
  });

  it('keeps the routes that read nothing of the page open', async () => {
    const h = agentHarness('lead');
    h.session.lives = true;

    expect((await h.call('GET', '/health')).status).toBe(200);
    expect((await h.call('GET', '/logs')).status).toBe(200);
  });

  it("does not touch an agent's own instance, and does not even ask there", async () => {
    const h = agentHarness('agent');
    h.session.lives = true;

    expect((await h.call('GET', '/console')).status).toBe(200);
    expect((await h.call('GET', '/events')).status).toBe(200);
    expect(h.session.asked).toBe(0);
  });
});
