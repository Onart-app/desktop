import { afterEach, describe, expect, it, vi } from 'vitest';

import { agentHarness, bodyJson, errorCode } from '../testing/agent-harness.ts';
import { installInputFixture, installPageFixture } from '../testing/cdp-fixtures.ts';
import { CDP_TIMEOUT_MS } from './cdp/session.ts';

afterEach(() => {
  vi.useRealTimers();
});

const A = { caller: 'a1' };

describe('inspect, input, viewport, cdp', () => {
  it('inspect answers the nodes, 404 for no match, 400 for a bad selector or props', async () => {
    const h = agentHarness();
    installPageFixture(h.door);
    expect(
      bodyJson(
        await h.call('POST', '/inspect', { body: { selector: '.panel', props: ['cursor'] } }),
      ),
    ).toMatchObject({
      ok: true,
      count: 1,
      nodes: [{ tag: 'div.panel', styles: { cursor: 'pointer' }, visible: { covered: false } }],
    });
    expect(
      bodyJson(await h.call('POST', '/inspect', { body: { selector: '.item', all: true } })),
    ).toMatchObject({ count: 2 });
    expect((await h.call('POST', '/inspect', { body: { selector: '.nothing' } })).status).toBe(404);
    const bad = await h.call('POST', '/inspect', { body: { selector: 'bad(' } });
    expect([bad.status, errorCode(bad)]).toEqual([400, 'bad-selector']);
    expect((await h.call('POST', '/inspect', { body: {} })).status).toBe(400);
    expect(
      (await h.call('POST', '/inspect', { body: { selector: 'a', props: 'color' } })).status,
    ).toBe(400);
  });

  it('input answers the points used, 404 for a selector with no box, 400 for a bad action', async () => {
    const h = agentHarness();
    installPageFixture(h.door);
    installInputFixture(h.door);
    expect(
      bodyJson(
        await h.call('POST', '/input', { body: { action: 'click', selector: '.panel' }, ...A }),
      ),
    ).toMatchObject({
      ok: true,
      action: 'click',
      points: [{ x: 60, y: 45 }],
    });
    expect(
      (await h.call('POST', '/input', { body: { action: 'click', selector: '.nothing' }, ...A }))
        .status,
    ).toBe(404);
    expect((await h.call('POST', '/input', { body: { action: 'smash' }, ...A })).status).toBe(400);
  });

  it('viewport answers the state without its internal base', async () => {
    const h = agentHarness();
    installInputFixture(h.door);
    const answer = bodyJson(
      await h.call('POST', '/viewport', { body: { width: 1024, height: 768 }, ...A }),
    );
    expect(answer).toEqual({
      ok: true,
      viewport: { kind: 'window', width: 1024, height: 768, deviceScaleFactor: 1, phone: false },
    });
    expect((await h.call('POST', '/viewport', { body: {}, ...A })).status).toBe(400);
  });

  it('cdp passes a method through and maps a protocol refusal to 422', async () => {
    const h = agentHarness();
    h.door.answer('Browser.getVersion', { product: 'Chrome/150' });
    expect(
      bodyJson(await h.call('POST', '/cdp', { body: { method: 'Browser.getVersion' }, ...A })),
    ).toEqual({
      ok: true,
      method: 'Browser.getVersion',
      result: { product: 'Chrome/150' },
    });
    const refused = await h.call('POST', '/cdp', { body: { method: 'Page.nonsense' }, ...A });
    expect([refused.status, errorCode(refused)]).toEqual([422, 'cdp-error']);
    for (const body of [
      {},
      { method: 'getVersion' },
      { method: 'Browser.getVersion', params: [] },
      { method: 'browser.x' },
    ]) {
      expect([body, (await h.call('POST', '/cdp', { body, ...A })).status]).toEqual([body, 400]);
    }
  });

  it('gives up on a protocol call the page never answers: 504, timeout, the lease back; a hung attach is not remembered', async () => {
    vi.useFakeTimers();
    const h = agentHarness('agent', { realClock: true });
    const answered = async () => {
      const pending = h.call('POST', '/cdp', { body: { method: 'Browser.getVersion' }, ...A });
      await vi.advanceTimersByTimeAsync(CDP_TIMEOUT_MS);
      const response = await pending;
      return [response.status, errorCode(response)];
    };
    const hang = () => new Promise(() => undefined);
    h.door.answerWith('Runtime.enable', hang);
    expect(await answered()).toEqual([504, 'timeout']);
    expect(h.rt.lease.holder()).toBeUndefined();

    h.door.answer('Runtime.enable', {});
    h.door.answer('Browser.getVersion', {});
    expect((await answered())[0]).toBe(200);

    h.door.answerWith('Browser.getVersion', hang);
    expect(await answered()).toEqual([504, 'timeout']);
    expect(h.rt.lease.holder()).toBeUndefined();
  });
});
