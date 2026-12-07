import { describe, expect, it, vi } from 'vitest';

import {
  FITTING_HEADER,
  HUB_BASE,
  HUB_MODEL,
  OTHER_HEADER,
  fakeSha,
  hubError,
  makeHubWorld,
} from '../../testing/index.ts';
import { parseLoraHeader } from '../../loras/index.ts';
import { makeHubList } from './hub-list.ts';

type World = ReturnType<typeof makeHubWorld>;

/** Puts a seeded repo's detail and headers in the cache, as the filler would have. */
const warm = async (world: World, id: string): Promise<void> => {
  const repo = world.client.content.repos[id];
  if (repo === undefined) {
    throw new Error(`no repo ${id}`);
  }
  const at = world.clock.now().getTime();
  await world.cache.putRepo(id, { at, data: { repo } });
  for (const sibling of repo.siblings) {
    const raw = world.client.content.headers[`${id}:${sibling.path}`];
    const header = parseLoraHeader(raw);
    if (sibling.sha256 !== undefined && header !== undefined) {
      await world.cache.putHeader(sibling.sha256, { at, data: { header } });
    }
  }
  // what the cache holds changed behind the list's back, as the filler's change would tell it
  world.listChanged();
};

const ids = async (world: World): Promise<string[]> =>
  (await world.list({ model: HUB_MODEL })).items.map((item) => item.repo);

describe('the pages', () => {
  /** Five repos with distinct downloads; `a/r5` is marked 18+. */
  const five = (world: World): void => {
    for (let at = 1; at <= 5; at += 1) {
      world.seed({
        id: `a/r${String(at)}`,
        listed: { downloads: at * 10, ...(at === 5 ? { tags: ['lora', 'nsfw'] } : {}) },
      });
    }
  };

  it('cuts the sorted list by the cursor and the limit, and counts every match', async () => {
    const world = makeHubWorld();
    five(world);
    const first = await world.list({ model: HUB_MODEL, limit: 2 });
    expect(first.items.map((item) => item.repo)).toEqual(['a/r5', 'a/r4']);
    expect([first.total, first.next]).toEqual([5, 2]);
    const last = await world.list({ model: HUB_MODEL, limit: 2, cursor: 4 });
    expect(last.items.map((item) => item.repo)).toEqual(['a/r1']);
    expect([last.total, last.next]).toEqual([5, null]);
  });

  it('applies the sort, the filters and the narrowing text before it counts', async () => {
    const world = makeHubWorld();
    five(world);
    expect((await world.list({ model: HUB_MODEL, filters: { adult: 'hide' } })).total).toBe(4);
    expect(
      (await world.list({ model: HUB_MODEL, filters: { adult: 'only' } })).items.map(
        (item) => item.repo,
      ),
    ).toEqual(['a/r5']);
    const narrowed = await world.list({ model: HUB_MODEL, narrow: 'R 3' });
    expect(narrowed.items.map((item) => item.repo)).toEqual(['a/r3']);
    expect(narrowed.total).toBe(1);
    await expect(world.list({ model: HUB_MODEL, limit: 101 })).rejects.toThrow();
  });
});

describe('the list and its freshness over the bases', () => {
  it('serves the cache as offline when a refresh fails, and does not retry before the pause is over', async () => {
    const world = makeHubWorld({ ttlMs: 1_000, retryMs: 60_000 });
    world.seed({ id: 'a/one' });
    await world.list({ model: HUB_MODEL });
    world.advance(2_000);
    world.client.fail(hubError('offline'));

    const down = await world.list({ model: HUB_MODEL });
    world.advance(30_000);
    const waiting = await world.list({ model: HUB_MODEL });
    world.advance(31_000);
    const retried = await world.list({ model: HUB_MODEL });

    expect(down.fetch).toEqual({
      state: 'offline',
      fetchedAt: '2026-10-18T10:00:00.000Z',
      retryAt: '2026-10-18T10:01:02.000Z',
    });
    expect(down.items).toHaveLength(1);
    expect(waiting.fetch.state).toBe('offline');
    expect(world.client.calls.filter((call) => call.startsWith('list:'))).toHaveLength(3);
    expect(retried.fetch.state).toBe('offline');
  });

  it('refuses an unknown model', async () => {
    await expect(makeHubWorld().list({ model: 'nope' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('lists a model with no base by a search for its family, the repo named so first, and opens a result', async () => {
    const world = makeHubWorld({ hub: false });
    const family = 'Fake model';
    world.seed({ id: 'a/popular', search: family, listed: { downloads: 900 } });
    world.seed({ id: 'b/Fake-model', search: family, listed: { downloads: 1 } });
    world.seed({ id: 'c/typed', search: 'ink', listed: { downloads: 5 } });

    expect(await ids(world)).toEqual(['b/Fake-model', 'a/popular']);
    expect(world.client.calls).toEqual([`search:${family}`]);
    const typed = await world.list({ model: HUB_MODEL, search: 'ink' });
    expect(typed.items.map((item) => item.repo)).toEqual(['c/typed']);
  });

  it('opens a card of a search no list of this run holds (a restart), and refuses a repo that is no LoRA', async () => {
    const world = makeHubWorld({ hub: false });
    world.seed({ id: 'c/typed', search: 'ink', listed: { downloads: 5 } });
    world.seed({ id: 'c/checkpoint', search: 'ink', detailed: { tags: ['diffusers'] } });

    expect((await world.detail({ model: HUB_MODEL, repo: 'c/typed' })).repo).toBe('c/typed');
    await expect(world.detail({ model: HUB_MODEL, repo: 'c/checkpoint' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('lists the files on this PC beside a model’s own list, not among what a typed search found', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'c/typed', search: 'ink' });
    world.install('own.safetensors', 'b'.repeat(64));

    expect((await world.list({ model: HUB_MODEL })).items.map((item) => item.repo)).toEqual([
      'local/own.safetensors',
    ]);
    const typed = await world.list({ model: HUB_MODEL, search: 'ink' });
    expect(typed.items.map((item) => item.repo)).toEqual(['c/typed']);
  });
});

describe('what the list shows', () => {
  it('merges two bases, once per repo, and fetches each base', async () => {
    const world = makeHubWorld({ extraBases: ['fake/base-b'] });
    world.seed({ id: 'a/one' });
    world.seed({ id: 'b/two', base: 'fake/base-b' });
    world.client.content.lists['fake/base-b'] = [
      ...(world.client.content.lists['fake/base-b'] ?? []),
      ...(world.client.content.lists[HUB_BASE] ?? []).filter((repo) => repo.id === 'a/one'),
    ];

    expect(await ids(world)).toEqual(['a/one', 'b/two']);
    expect(world.client.calls.toSorted()).toEqual(['list:fake/base-b', `list:${HUB_BASE}`]);
  });

  it('drops repos with no .safetensors', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/open' });
    world.seed({ id: 'a/none', listed: { siblings: [{ path: 'README.md' }, { path: 'x.bin' }] } });

    expect(await ids(world)).toEqual(['a/open']);
  });

  it('lists a gated repo with its download locked until a token is stored', async () => {
    const without = makeHubWorld();
    without.seed({ id: 'a/open' });
    without.seed({ id: 'a/gated', listed: { gated: true } });
    const rows = (await without.list({ model: HUB_MODEL })).items;
    expect(rows.map((row) => [row.repo, row.needsKey])).toEqual([
      ['a/gated', 'huggingface'],
      ['a/open', undefined],
    ]);

    const withToken = makeHubWorld({ tokenSet: true });
    withToken.seed({ id: 'a/gated', listed: { gated: true } });
    const [row] = (await withToken.list({ model: HUB_MODEL })).items;
    expect(row?.needsKey).toBeUndefined();
  });

  it('carries the marks, dates and counts of a repo', async () => {
    const world = makeHubWorld();
    world.seed({
      id: 'a/edit',
      files: [{ path: 'a.safetensors' }, { path: 'b.safetensors' }],
      listed: {
        author: 'author',
        likes: 7,
        downloads: 99,
        tags: ['lora', 'NSFW'],
        pipelineTag: 'image-to-image',
        license: 'other',
        createdAt: '2026-09-01T00:00:00Z',
        lastModified: 'not a date',
      },
    });

    const [item] = (await world.list({ model: HUB_MODEL })).items;

    expect(item).toEqual({
      repo: 'a/edit',
      author: 'author',
      name: 'edit',
      provider: 'huggingface',
      likes: 7,
      downloads: 99,
      createdAt: '2026-09-01T00:00:00.000Z',
      kind: 'edit',
      nsfw: true,
      license: 'other',
      licenseClass: 'unknown',
      fileCount: 2,
      installed: false,
    });
  });

  it('shows files with verdicts and a thumbnail once the detail is cached', async () => {
    const world = makeHubWorld();
    world.seed({
      id: 'a/one',
      detailed: {
        widget: [
          { prompt: 'a cat', image: 'https://huggingface.co/a/one/resolve/main/images/x.png' },
        ],
      },
    });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/one');

    const [item] = (await world.list({ model: HUB_MODEL })).items;

    expect(item?.files).toEqual([
      {
        path: 'lora.safetensors',
        bytes: 1_000,
        sha256: fakeSha('a/one/lora.safetensors'),
        compatibility: 'compatible',
        state: { state: 'missing' },
      },
    ]);
    const thumb = item?.thumb ?? '';
    expect(thumb).toMatch(/^\/hub\/images\/[0-9a-f]{32}$/);
    expect(world.index.urlOf(thumb.slice('/hub/images/'.length))).toBe(
      `https://huggingface.co/a/one/resolve/${world.client.content.repos['a/one']?.sha ?? ''}/images/x.png`,
    );
  });

  it('judges only the files it has no kept verdict for after a restart', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/one' });
    world.seed({ id: 'a/two' });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/one');
    await world.list({ model: HUB_MODEL });
    expect(world.cache.kept).toBeDefined();

    // a new use case over the same cache is a restarted studio; `a/two` is judged after the restart
    const restarted = makeHubList({
      client: world.client,
      cache: world.cache,
      catalog: world.catalog,
      manifests: world.manifests,
      clock: world.clock,
      thumbs: world.index,
    });
    await warm(world, 'a/two');
    const read = vi.spyOn(world.cache, 'header');
    const { items } = await restarted.list({ model: HUB_MODEL });

    expect(read.mock.calls.map(([sha]) => sha)).toEqual([fakeSha('a/two/lora.safetensors')]);
    expect(items.flatMap((item) => item.files?.map((file) => file.compatibility) ?? [])).toEqual([
      'compatible',
      'compatible',
    ]);
    expect(Object.keys(world.cache.kept?.data ?? {})).toHaveLength(2);
  });

  it('shows no files and no thumbnail before the detail is cached', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/one' });

    const [item] = (await world.list({ model: HUB_MODEL })).items;

    expect(item).not.toHaveProperty('files');
    expect(item).not.toHaveProperty('thumb');
    expect(item?.fileCount).toBe(1);
  });

  it('hides a repo whose every checked file is for another model by default, and lists it with «Сумісність: усі»', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/other', files: [{ path: 'a.safetensors', header: OTHER_HEADER }] });
    world.seed({
      id: 'a/mixed',
      files: [
        { path: 'a.safetensors', header: OTHER_HEADER },
        { path: 'b.safetensors', header: FITTING_HEADER },
      ],
    });
    world.seed({
      id: 'a/partial',
      files: [
        { path: 'a.safetensors', header: OTHER_HEADER },
        { path: 'b.safetensors', header: FITTING_HEADER },
      ],
    });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/other');
    await warm(world, 'a/mixed');
    await warm(world, 'a/partial');
    // The second file of a/partial has no cached header yet.
    world.cache.headers.delete(world.client.content.repos['a/partial']?.siblings[1]?.sha256 ?? '');

    const shown = (await world.list({ model: HUB_MODEL })).items;

    expect(shown.map((item) => item.repo)).toEqual(['a/mixed', 'a/partial']);
    expect(shown[1]?.files?.map((file) => file.compatibility)).toEqual([
      'incompatible',
      'unchecked',
    ]);
    const every = await world.list({ model: HUB_MODEL, filters: { compat: 'any' } });
    expect(every.items.map((item) => item.repo)).toEqual(['a/mixed', 'a/other', 'a/partial']);
  });

  it('drops a repo whose detail holds no downloadable file', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/nohash', detailed: { siblings: [{ path: 'a.safetensors', bytes: 5 }] } });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/nohash');

    expect(await ids(world)).toEqual([]);
  });

  it('marks a repo installed by a file’s hash or by the origin of a catalog file', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/byhash' });
    world.seed({ id: 'a/byorigin' });
    world.seed({ id: 'a/not' });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/byhash');
    world.install('byhash.safetensors', fakeSha('a/byhash/lora.safetensors'));
    world.install('hf\\a\\byorigin\\lora.safetensors', fakeSha('elsewhere'));
    world.origins.put({
      sha256: fakeSha('elsewhere'),
      repo: 'a/byorigin',
      revision: 'c'.repeat(40),
      path: 'lora.safetensors',
      label: 'byorigin',
      triggerWords: [],
      triggerSource: null,
      nsfw: false,
      kind: 'image',
      downloadedAt: 1,
    });
    await world.catalog.list();
    await world.catalog.settled();

    const items = new Map(
      (await world.list({ model: HUB_MODEL })).items.map((item) => [item.repo, item]),
    );

    expect(items.get('a/byhash')?.installed).toBe(true);
    expect(items.get('a/byhash')?.files?.[0]?.state).toEqual({
      state: 'present',
      name: 'byhash.safetensors',
      byHand: true,
    });
    expect(items.get('a/byorigin')?.installed).toBe(true);
    expect(items.get('a/not')?.installed).toBe(false);
  });

  it('shows an installed older revision of the same path as missing, not present', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/one', files: [{ path: 'lora.safetensors', bytes: 1_000 }] });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/one');
    world.install('hf\\a\\one\\lora.safetensors', fakeSha('the-old-revision'), 1_000);
    await world.catalog.list();
    await world.catalog.settled();

    const item = (await world.list({ model: HUB_MODEL })).items[0];

    expect(item?.files?.[0]?.state).toEqual({ state: 'missing' });
  });

  it('reads and judges a cached header once, not on every list call', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/one', files: [{ path: 'x.safetensors' }, { path: 'y.safetensors' }] });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/one');
    const reads = vi.spyOn(world.cache, 'header');

    const first = await world.list({ model: HUB_MODEL });
    const readsAfterFirst = reads.mock.calls.length;
    const second = await world.list({ model: HUB_MODEL });

    expect(first.items[0]?.files?.map((one) => one.compatibility)).toEqual([
      'compatible',
      'compatible',
    ]);
    expect(readsAfterFirst).toBe(2);
    expect(reads.mock.calls).toHaveLength(readsAfterFirst);
    expect(second).toEqual(first);
  });

  it('shows queued and downloading files from the queue', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/one', files: [{ path: 'a.safetensors' }, { path: 'b.safetensors' }] });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/one');
    world.downloads.queue.set('a/one:a.safetensors', { state: 'queued' });
    world.downloads.queue.set('a/one:b.safetensors', {
      state: 'downloading',
      received: 10,
      total: 1_000,
      percent: 1,
    });

    const [item] = (await world.list({ model: HUB_MODEL })).items;

    expect(item?.files?.map((file) => file.state.state)).toEqual(['queued', 'downloading']);
  });
});

describe('what the list hands to the filler', () => {
  it('hands over repos without a current detail and repos with unchecked files, not complete ones', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/bare' });
    world.seed({ id: 'a/half' });
    world.seed({ id: 'a/done' });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/half');
    world.cache.headers.delete(world.client.content.repos['a/half']?.siblings[0]?.sha256 ?? '');
    await warm(world, 'a/done');
    world.filled.length = 0;

    await world.list({ model: HUB_MODEL });

    expect(world.filled).toEqual([['a/bare', 'a/half']]);
  });

  it('treats a detail of another commit as missing', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/one', listed: { sha: 'f'.repeat(40) } });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/one');
    world.filled.length = 0;

    await world.list({ model: HUB_MODEL });

    expect(world.filled).toEqual([['a/one']]);
  });

  it('hands over nothing when everything is read', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/done' });
    await world.list({ model: HUB_MODEL });
    await warm(world, 'a/done');
    world.filled.length = 0;

    await world.list({ model: HUB_MODEL });

    expect(world.filled.at(-1)).toEqual([]);
  });
});
