import { describe, expect, it } from 'vitest';

import { hubError, makeProbeHub } from '../testing/index.ts';

const KEY = 'base';

/** A probe whose list under {@link KEY} holds `ids`. */
const probe = (ids: string[], options: Parameters<typeof makeProbeHub>[0] = {}) => {
  const hub = makeProbeHub(options);
  hub.client.content.lists[KEY] = ids.map((id) => hub.seed(id));
  return hub;
};

describe('the cached list', () => {
  it('fetches once, serves the cache while it is fresh, and fetches again when it is stale', async () => {
    const hub = probe(['a/one']);

    const first = await hub.loadList(KEY, 1_000);
    hub.advance(999);
    const second = await hub.loadList(KEY, 1_000);
    hub.advance(2);
    hub.client.content.lists[KEY] = [hub.seed('b/two')];
    const third = await hub.loadList(KEY, 1_000);

    expect(first).toMatchObject({
      repos: [{ id: 'a/one' }],
      fetchedAt: Date.parse('2026-10-25T10:00:00.000Z'),
    });
    expect(second.fetchedAt).toBe(first.fetchedAt);
    expect(third.repos.map((repo) => repo.id)).toEqual(['b/two']);
    expect(hub.client.calls).toEqual([`list:${KEY}`, `list:${KEY}`]);
  });

  it('serves the older list with its failure, and tries again only after the pause', async () => {
    const hub = probe(['a/one'], { retryMs: 60_000 });
    await hub.loadList(KEY, 1_000);
    hub.advance(2_000);
    hub.client.fail(hubError('offline'));

    const down = await hub.loadList(KEY, 1_000);
    hub.advance(30_000);
    const waiting = await hub.loadList(KEY, 1_000);
    hub.advance(31_000);
    hub.client.fail(undefined);
    const back = await hub.loadList(KEY, 1_000);

    expect(down.failure).toEqual({
      reason: 'offline',
      retryAt: Date.parse('2026-10-25T10:01:02.000Z'),
    });
    expect(down.repos).toHaveLength(1);
    expect(waiting.failure).toEqual(down.failure);
    expect(hub.client.calls).toHaveLength(3);
    expect(back.failure).toBeUndefined();
  });

  it('names a rate limit with the time HF gave, and any other failure failed', async () => {
    const hub = probe(['a/one']);
    await hub.loadList(KEY, 1);
    hub.advance(10);
    const retryAt = Date.parse('2026-10-25T10:05:00.000Z');
    hub.client.fail(hubError('rate-limited', { retryAt }));

    expect((await hub.loadList(KEY, 1)).failure).toEqual({ reason: 'rate-limited', retryAt });

    const other = probe(['a/one']);
    await other.loadList(KEY, 1);
    other.advance(10);
    other.client.fail(hubError('http', { status: 500 }));
    expect((await other.loadList(KEY, 1)).failure?.reason).toBe('failed');
  });

  it('shows nothing, with no time of data, when the first fetch fails', async () => {
    const hub = probe([]);
    hub.client.fail(hubError('offline'));

    const answer = await hub.loadList(KEY);

    expect(answer.repos).toEqual([]);
    expect(answer.failure?.reason).toBe('offline');
    expect(answer).not.toHaveProperty('fetchedAt');
  });

  it('serves the fetched list as fresh even when the cache cannot be written', async () => {
    const hub = probe(['a/one']);
    hub.cache.putList = () => Promise.reject(new Error('the disk is full'));

    const answer = await hub.loadList(KEY);

    expect(answer.repos.map((repo) => repo.id)).toEqual(['a/one']);
    expect(answer).not.toHaveProperty('failure');
  });

  it('makes one fetch for two callers at once', async () => {
    const hub = probe(['a/one']);
    const release = hub.client.hold('list');

    const both = Promise.all([hub.loadList(KEY), hub.loadList(KEY)]);
    await Promise.resolve();
    release();
    const [one, two] = await both;

    expect(hub.client.calls).toEqual([`list:${KEY}`]);
    expect(one).toEqual(two);
  });
});
