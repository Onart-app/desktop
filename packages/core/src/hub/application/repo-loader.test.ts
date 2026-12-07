import { describe, expect, it } from 'vitest';

import { flattenDoc } from '../domain/doc-text.ts';
import { fakeSha, hubError, makeProbeHub } from '../testing/index.ts';

const ID = 'owner/Repo';
const SHA = fakeSha(`${ID}/a.bin`);
const input = { id: ID, revision: 'a'.repeat(40), path: 'a.bin', sha256: SHA };

const probe = (readme?: string) => {
  const hub = makeProbeHub();
  hub.seed(ID);
  if (readme !== undefined) {
    hub.client.content.readmes[ID] = readme;
  }
  return hub;
};

describe('the repo loader', () => {
  it('caches a header, and an unreadable one as the catalog’s unreadable header', async () => {
    const hub = probe();

    expect(await hub.loader.header(input)).toBe('header of a.bin');
    expect(await hub.loader.cachedHeader(SHA)).toBe('header of a.bin');
    await hub.loader.header(input);
    expect(hub.client.calls).toEqual([`header:${ID}:a.bin`]);

    const big = probe();
    big.client.fail(hubError('too-large'));
    expect(await big.loader.header(input)).toBe('unreadable:too-large');
    big.client.fail(hubError('format'));
    expect(await big.loader.cachedHeader(SHA)).toBe('unreadable:too-large');
  });

  it('caches nothing and throws when the network stops a header read', async () => {
    const hub = probe();
    hub.client.fail(hubError('offline'));

    await expect(hub.loader.header(input)).rejects.toMatchObject({
      details: { reason: 'offline' },
    });
    expect(await hub.loader.cachedHeader(SHA)).toBeUndefined();
  });

  it('shares a header read between callers', async () => {
    const hub = probe();
    const release = hub.client.hold('header');

    const both = Promise.all([hub.loader.header(input), hub.loader.header(input)]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    release();
    await both;

    expect(hub.client.calls).toHaveLength(1);
  });

  it('keeps the README across a refetch of the same commit, and drops it for a new one', async () => {
    const hub = probe('# Hi');
    const first = await hub.loader.load(ID, {});
    await hub.loader.withReadme(ID, first.record);

    hub.advance(25 * 3_600_000);
    const again = await hub.loader.load(ID, {});
    expect(again.fetched).toBe(true);
    expect(again.record.data.readme?.revision).toBe(first.record.data.repo.sha);
    expect(flattenDoc(again.record.data.readme?.doc ?? [])).toBe('Hi');

    const repo = hub.client.content.repos[ID];
    if (repo !== undefined) {
      hub.client.content.repos[ID] = { ...repo, sha: 'e'.repeat(40) };
    }
    hub.advance(25 * 3_600_000);
    const moved = await hub.loader.load(ID, {});
    expect(moved.record.data.readme).toBeUndefined();
  });

  it('stores an empty README for a repo without one, and does not ask again', async () => {
    const hub = probe();
    const { record } = await hub.loader.load(ID, {});

    const once = await hub.loader.withReadme(ID, record);
    await hub.loader.withReadme(ID, once);

    expect(once.data.readme?.doc).toEqual([]);
    expect(hub.client.calls.filter((call) => call.startsWith('readme:'))).toHaveLength(1);
  });

  it('goes on without a README when the fetch fails', async () => {
    const hub = probe('text');
    const { record } = await hub.loader.load(ID, {});
    hub.client.fail(hubError('offline'));

    const same = await hub.loader.withReadme(ID, record);

    expect(same.data.readme).toBeUndefined();
  });

  it('answers with the README even when the cache cannot be written', async () => {
    const hub = probe('# Hi');
    const { record } = await hub.loader.load(ID, {});
    hub.cache.putRepo = () => Promise.reject(new Error('the file is held'));

    const next = await hub.loader.withReadme(ID, record);

    expect(flattenDoc(next.data.readme?.doc ?? [])).toBe('Hi');
  });

  it('answers a fetched detail and a fetched header when the cache cannot be written', async () => {
    const hub = probe();
    hub.cache.putRepo = () => Promise.reject(new Error('the file is held'));
    hub.cache.putHeader = () => Promise.reject(new Error('the file is held'));

    const loaded = await hub.loader.load(ID, {});
    const header = await hub.loader.header(input);

    expect(loaded).toMatchObject({ fetched: true, fetch: { state: 'fresh' } });
    expect(header).toBe('header of a.bin');
  });

  it('serves a cached detail without a request while it is current', async () => {
    const hub = probe();
    await hub.loader.load(ID, {});

    const second = await hub.loader.load(ID, {});

    expect(second.fetched).toBe(false);
    expect(hub.client.calls).toEqual([`repo:${ID}`]);
  });

  it.each([
    ['offline', {}, {}],
    [
      'rate-limited',
      { retryAt: Date.parse('2026-10-25T10:05:00.000Z') },
      { retryAt: '2026-10-25T10:05:00.000Z' },
    ],
    ['gated', {}, {}],
  ] as const)('refuses with CONFLICT %s when nothing is cached', async (reason, thrown, shown) => {
    const hub = probe();
    hub.client.fail(hubError(reason, thrown));

    await expect(hub.loader.load(ID, {})).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason, repo: ID, ...shown },
    });
  });

  it('serves the older detail with its failure when a refresh fails', async () => {
    const hub = probe();
    await hub.loader.load(ID, {});
    hub.advance(25 * 3_600_000);
    hub.client.fail(hubError('offline'));

    const stale = await hub.loader.load(ID, {});

    expect(stale.fetched).toBe(false);
    expect(stale.fetch.state).toBe('offline');
  });
});
