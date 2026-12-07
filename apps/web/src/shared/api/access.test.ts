import { describe, expect, it, vi } from 'vitest';

import { createAccessApi, isUnauthorized } from './access.ts';
import { startEventStream } from './events.ts';

import type { StudioClient } from './client.ts';
import { until } from '../../testing/until.ts';

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the guard page API', () => {
  it('asks whether the device is held at the door', async () => {
    const fetcher = vi.fn(() => Promise.resolve(json({ locked: true })));
    const api = createAccessApi('http://studio.test', fetcher);
    expect(await api.status()).toEqual({ locked: true });
    expect(fetcher).toHaveBeenCalledWith('http://studio.test/access/status', expect.anything());
  });

  it('answers null when the studio does not answer or answers something else', async () => {
    expect(await createAccessApi('', () => Promise.reject(new Error('down'))).status()).toBeNull();
    expect(await createAccessApi('', () => Promise.resolve(json({ nope: 1 }))).status()).toBeNull();
  });

  it('sends the password as JSON with the client header, and reads a good answer', async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const fetcher = (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      return Promise.resolve(json({ ok: true }));
    };
    const outcome = await createAccessApi('http://studio.test', fetcher).unlock('hunter22');
    expect(outcome).toEqual({ ok: true });
    const [url, init] = calls[0] ?? [];
    expect(url).toBe('http://studio.test/access/unlock');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"password":"hunter22"}');
    expect((init?.headers as Record<string, string>)['x-onart-client']).toBe('web');
  });

  it('reads a wrong password, a wait and a silent studio', async () => {
    const refuse = (details: unknown) =>
      createAccessApi('', () =>
        Promise.resolve(json({ code: 'UNAUTHORIZED', message: 'x', details }, 401)),
      );
    expect(await refuse({ reason: 'wrong-password' }).unlock('x')).toEqual({
      ok: false,
      reason: 'wrong-password',
    });
    expect(await refuse({ reason: 'wait', retryAfterSec: 20 }).unlock('x')).toEqual({
      ok: false,
      reason: 'wait',
      retryAfterSec: 20,
    });
    expect(await refuse('garbage').unlock('x')).toEqual({ ok: false, reason: 'wrong-password' });
    expect(await createAccessApi('', () => Promise.reject(new Error('down'))).unlock('x')).toEqual({
      ok: false,
      reason: 'unreachable',
    });
    expect(await createAccessApi('', () => Promise.resolve(json({}, 500))).unlock('x')).toEqual({
      ok: false,
      reason: 'unreachable',
    });
  });
});

describe('isUnauthorized', () => {
  it('knows the studio\'s "enter the password first" by its code or status', () => {
    expect(isUnauthorized({ code: 'UNAUTHORIZED' })).toBe(true);
    expect(isUnauthorized({ status: 401 })).toBe(true);
    expect(isUnauthorized({ code: 'FORBIDDEN', status: 403 })).toBe(false);
    expect(isUnauthorized(new Error('x'))).toBe(false);
    expect(isUnauthorized(null)).toBe(false);
  });
});

/** A stream that is open and says nothing. */
async function* quietStream(): AsyncGenerator<never> {
  yield await new Promise<never>(() => undefined);
}

describe('the event stream and the password', () => {
  it('tells when it is refused, keeps trying and is live once let in', async () => {
    const locked = { value: true };
    const client = {
      events: () =>
        locked.value
          ? Promise.reject(Object.assign(new Error('Unauthorized'), { code: 'UNAUTHORIZED' }))
          : Promise.resolve(quietStream()),
    } as unknown as StudioClient;
    const seen = { refused: 0, states: [] as string[] };
    const stop = startEventStream({
      client,
      retryDelay: () => 2,
      onEvent: () => undefined,
      onResumed: () => undefined,
      onState: (state) => seen.states.push(state),
      onLastEventId: () => undefined,
      onUnauthorized: () => {
        seen.refused += 1;
      },
    });
    await until(() => {
      expect(seen.refused).toBeGreaterThanOrEqual(2);
    });
    locked.value = false;
    await until(() => {
      expect(seen.states).toContain('live');
    });
    stop();
  });
});
