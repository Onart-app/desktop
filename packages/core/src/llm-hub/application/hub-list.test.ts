import { describe, expect, it, vi } from 'vitest';

import { fakeSha, makeLlmHubWorld } from '../../testing/index.ts';

const GB = 1_000_000_000;
const QWEN = 'unsloth/Qwen3.5-4B-GGUF';

/** A repo of the usual shape: three quants and a projector. */
const qwen = (world: ReturnType<typeof makeLlmHubWorld>, id = QWEN, listed = {}, via?: string) =>
  world.seed({
    id,
    files: [
      { path: 'M-Q8_0.gguf', bytes: 4.5 * GB },
      { path: 'M-Q6_K.gguf', bytes: 3.5 * GB },
      { path: 'M-Q4_K_M.gguf', bytes: 2.8 * GB },
      { path: 'mmproj-F16.gguf', bytes: 0.7 * GB },
    ],
    listed,
    ...(via === undefined ? {} : { via }),
  });

describe('the studio’s catalog', () => {
  it('asks the wide window and each trusted author once, then the shortlist repos the answers lack by id', async () => {
    const world = makeLlmHubWorld();
    qwen(world);
    await world.list({});
    const lists = world.client.calls.filter((call) => call.startsWith('list:'));
    expect(lists).toEqual([
      'list:wide',
      'list:author:unsloth',
      'list:author:bartowski',
      'list:author:lmstudio-community',
      'list:author:ggml-org',
      'list:author:Qwen',
      'list:author:google',
      'list:author:mistralai',
    ]);
    const byId = world.client.calls.filter((call) => call.startsWith('repo:'));
    expect(byId).toHaveLength(6);
    expect(byId).not.toContain(`repo:${QWEN}`);
    expect(byId).toContain('repo:mistralai/Ministral-3-8B-Instruct-2512-GGUF');
  });

  it('shows the shortlist first in its own order, then the rest by downloads', async () => {
    const world = makeLlmHubWorld();
    qwen(world, 'bartowski/Popular-GGUF', { downloads: 5000 });
    qwen(world, 'bartowski/Quiet-GGUF', { downloads: 3 });
    qwen(world, 'unsloth/Qwen3.5-9B-GGUF', { downloads: 1 });
    qwen(world, QWEN, { downloads: 2 });
    const { items } = await world.list({});
    expect(items.map((one) => one.repo)).toEqual([
      QWEN,
      'unsloth/Qwen3.5-9B-GGUF',
      'bartowski/Popular-GGUF',
      'bartowski/Quiet-GGUF',
    ]);
    expect(items[0]?.curated).toEqual({ order: 0 });
    expect(items[1]?.curated).toEqual({ order: 1 });
    expect(items[2]).not.toHaveProperty('curated');
    expect(items.every((one) => one.trusted)).toBe(true);
  });

  it('lists a stranger’s repo from the wide window, marked, after the shortlist', async () => {
    const world = makeLlmHubWorld();
    qwen(world, 'someone/abliterated-GGUF', { downloads: 90_000 }, 'wide');
    qwen(world, 'unsloth/Qwen3.5-9B-GGUF', { downloads: 1 });
    const { items } = await world.list({});
    expect(items.map((one) => [one.repo, one.trusted])).toEqual([
      ['unsloth/Qwen3.5-9B-GGUF', true],
      ['someone/abliterated-GGUF', false],
    ]);
  });

  it('lists a model whose architecture the engine does not know, with its reason, and one with no reading as runnable', async () => {
    const world = makeLlmHubWorld();
    qwen(world, 'someone/newer-GGUF', { gguf: { architecture: 'zenith9' } }, 'wide');
    qwen(world, 'someone/older-GGUF', { gguf: { architecture: 'Qwen3' } }, 'wide');
    qwen(world, 'someone/unread-GGUF', {}, 'wide');
    const { items } = await world.list({ sort: 'popular' });
    const flags = Object.fromEntries(items.map((one) => [one.repo, one.needsNewerEngine]));
    expect(flags).toEqual({
      'someone/newer-GGUF': true,
      'someone/older-GGUF': undefined,
      'someone/unread-GGUF': undefined,
    });
  });

  it('drops projector-only repos and repos with no .gguf, lists a gated repo locked until a token is stored, and keeps a shortlist repo fetched by id', async () => {
    const world = makeLlmHubWorld();
    qwen(world, 'unsloth/ok');
    qwen(world, 'unsloth/gated', { gated: true });
    qwen(world, 'unsloth/clip', { gguf: { architecture: 'clip' } });
    qwen(world, 'unsloth/onnx', { siblings: [{ path: 'model.onnx' }] });
    qwen(world, 'unsloth/gemma-4-E4B-it-GGUF');
    world.client.content.lists['author:unsloth'] = (
      world.client.content.lists['author:unsloth'] ?? []
    ).filter((repo) => repo.id !== 'unsloth/gemma-4-E4B-it-GGUF');
    const { items } = await world.list({});
    expect(items.map((one) => [one.repo, one.needsKey])).toEqual([
      ['unsloth/gemma-4-E4B-it-GGUF', undefined],
      ['unsloth/gated', 'huggingface'],
      ['unsloth/ok', undefined],
    ]);
  });
});

describe('the pages', () => {
  /** Seven repos with distinct downloads, none curated. */
  const seven = (world: ReturnType<typeof makeLlmHubWorld>): void => {
    for (let at = 1; at <= 7; at += 1) {
      qwen(world, `bartowski/m${String(at)}-GGUF`, { downloads: at * 10 });
    }
  };

  it('cuts the sorted list by the cursor and the limit, and counts every match', async () => {
    const world = makeLlmHubWorld();
    seven(world);
    const first = await world.list({ sort: 'popular', limit: 3 });
    expect(first.items.map((one) => one.repo)).toEqual([
      'bartowski/m7-GGUF',
      'bartowski/m6-GGUF',
      'bartowski/m5-GGUF',
    ]);
    expect([first.total, first.next]).toEqual([7, 3]);
    const second = await world.list({ sort: 'popular', limit: 3, cursor: first.next ?? 0 });
    expect(second.items.map((one) => one.repo)).toEqual([
      'bartowski/m4-GGUF',
      'bartowski/m3-GGUF',
      'bartowski/m2-GGUF',
    ]);
    expect(second.next).toBe(6);
    const last = await world.list({ sort: 'popular', limit: 3, cursor: 6 });
    expect(last.items.map((one) => one.repo)).toEqual(['bartowski/m1-GGUF']);
    expect([last.total, last.next]).toEqual([7, null]);
  });

  it('answers the first 50 rows by default, in the shortlist-first order', async () => {
    const world = makeLlmHubWorld();
    seven(world);
    qwen(world, QWEN, { downloads: 1 });
    const page = await world.list({});
    expect(page.items[0]?.repo).toBe(QWEN);
    expect([page.items.length, page.total, page.next]).toEqual([8, 8, null]);
  });

  it('narrows by the typed text and cuts by the memory filter before it counts', async () => {
    const world = makeLlmHubWorld({ autoFill: true, gpuMb: 4096, ramMb: 8192 });
    qwen(world);
    qwen(world, 'unsloth/Gemma-4-GGUF');
    world.seed({ id: 'unsloth/huge', files: [{ path: 'H-Q4_K_M.gguf', bytes: 40 * GB }] });
    await world.list({});
    await world.filler.settled();
    world.advance(2_000);
    const all = await world.list({ filters: { memory: 'all' } });
    expect(all.total).toBe(3);
    const supported = await world.list({});
    expect(supported.items.map((one) => one.repo)).not.toContain('unsloth/huge');
    expect(supported.total).toBe(2);
    const narrowed = await world.list({ narrow: 'GEMMA 4', filters: { memory: 'all' } });
    expect(narrowed.items.map((one) => one.repo)).toEqual(['unsloth/Gemma-4-GGUF']);
    expect(narrowed.total).toBe(1);
  });

  it('pages a wide search the same way and refuses what the contract refuses', async () => {
    const world = makeLlmHubWorld();
    for (let at = 1; at <= 3; at += 1) {
      world.seed({
        id: `stranger/abliterated-${String(at)}-GGUF`,
        files: [{ path: 'M-Q4_K_M.gguf' }],
        via: 'search:abliterated',
        listed: { downloads: at },
      });
    }
    const page = await world.list({ search: 'abliterated', sort: 'popular', limit: 2 });
    expect(page.items.map((one) => one.repo)).toEqual([
      'stranger/abliterated-3-GGUF',
      'stranger/abliterated-2-GGUF',
    ]);
    expect([page.total, page.next]).toEqual([3, 2]);
    await expect(world.list({ limit: 101 })).rejects.toThrow();
  });
});

describe('the built rows are kept for the pages', () => {
  it('builds again when the filler has read more, the installed files changed or the list was refreshed', async () => {
    const world = makeLlmHubWorld({ autoFill: true });
    qwen(world);
    const reads = vi.spyOn(world.cache, 'repo');
    await world.list({});
    await world.filler.settled();
    // the filler's change made the next call see the detail it read
    expect((await world.list({})).items[0]).toHaveProperty('recommended');
    const filled = reads.mock.calls.length;
    await world.list({});
    expect(reads).toHaveBeenCalledTimes(filled);

    const q6 = world.file(QWEN, 'M-Q6_K.gguf');
    world.installed.files = [{ id: 'hf/x/M-Q6_K.gguf', bytes: q6.bytes, sha256: q6.sha256 }];
    expect((await world.list({})).items[0]?.installed).toBe(true);

    // a file placed by hand (no origin repo) with a quant's hash belongs to the repo's card: `here` names it
    world.installed.files = [{ id: 'M-Q6_K.gguf', bytes: q6.bytes, sha256: q6.sha256 }];
    const placed = (await world.list({})).items[0];
    expect(placed?.installed).toBe(true);
    expect(placed?.here).toEqual(['M-Q6_K.gguf']);

    world.advance(3_700_000);
    await world.list({});
    expect(reads.mock.calls.length).toBeGreaterThan(filled);
  });
});

describe('a wide search', () => {
  it('asks the whole of Hugging Face once, marks strangers untrusted, and caches ten minutes per query', async () => {
    const world = makeLlmHubWorld();
    world.seed({
      id: 'stranger/abliterated-GGUF',
      files: [{ path: 'M-Q4_K_M.gguf' }],
      via: 'search:abliterated',
    });
    const first = await world.list({ search: 'abliterated' });
    expect(world.client.calls).toEqual(['list:search:abliterated']);
    expect(first.items.map((one) => [one.repo, one.trusted])).toEqual([
      ['stranger/abliterated-GGUF', false],
    ]);

    world.advance(599_000);
    await world.list({ search: 'Abliterated' });
    expect(world.client.calls).toHaveLength(1);
    world.advance(2_000);
    await world.list({ search: 'abliterated' });
    expect(world.client.calls).toHaveLength(2);
    await world.list({ search: 'other' });
    expect(world.client.calls.at(-1)).toBe('list:search:other');
    expect([...world.cache.lists.keys()].filter((key) => key.startsWith('search__'))).toHaveLength(
      2,
    );
    expect([...world.cache.lists.keys()].every((key) => !key.includes('abliterated'))).toBe(true);
  });
});

describe('the rows', () => {
  it('are bare before the detail is read: the facts the list gave, fit unknown, handed to the filler', async () => {
    const world = makeLlmHubWorld();
    qwen(world, QWEN, {
      gguf: { architecture: 'qwen35', contextLength: 262_144, totalParams: 4_020_000_000 },
    });
    const { items, gpu } = await world.list({});
    expect(gpu).toEqual({ totalMb: 12_288 });
    expect(items[0]).toMatchObject({
      repo: QWEN,
      fit: 'unknown',
      installed: false,
      architecture: 'qwen35',
      contextMax: 262_144,
      params: '4B',
    });
    expect(items[0]).not.toHaveProperty('recommended');
    expect(items[0]).not.toHaveProperty('vision');
    expect(world.filled).toEqual([[QWEN]]);
  });

  it('carry the fit of the recommended quant, the vision flag and the quant count once the filler has read the repo', async () => {
    const world = makeLlmHubWorld({ autoFill: true });
    qwen(world);
    await world.list({});
    await world.filler.settled();
    world.advance(2_000);
    const { items } = await world.list({});
    const row = items[0];
    expect(row).toMatchObject({
      repo: QWEN,
      fit: 'full',
      vision: true,
      quantCount: 3,
      architecture: 'qwen35',
      params: '4B',
      contextMax: 262_144,
    });
    expect(row?.recommended).toMatchObject({
      label: 'Q6_K',
      role: 'model',
      fit: 'full',
      state: { state: 'missing' },
      needMb: world.need(3.5 * GB, 0.7 * GB),
    });
    // Repo and header are read; the list now has nothing to hand over.
    expect(world.filled.at(-1)).toEqual([]);
  });

  it('mark a repo that does not fit this GPU but fits with the RAM as partial, and one that fits nowhere as none', async () => {
    const world = makeLlmHubWorld({ autoFill: true, gpuMb: 4096, ramMb: 8192 });
    qwen(world);
    world.seed({ id: 'unsloth/huge', files: [{ path: 'H-Q4_K_M.gguf', bytes: 40 * GB }] });
    await world.list({});
    await world.filler.settled();
    world.advance(2_000);
    const { items } = await world.list({ filters: { memory: 'all' } });
    const fits = Object.fromEntries(items.map((one) => [one.repo, one.fit]));
    expect(fits).toEqual({ [QWEN]: 'partial', 'unsloth/huge': 'none' });
    expect(items.find((one) => one.repo === QWEN)).not.toHaveProperty('recommended');
    // no quant is picked, but the size of the one the row is judged by stays in place
    expect(items.find((one) => one.repo === QWEN)?.smallest).toMatchObject({
      label: 'Q4_K_M',
      bytes: 2.8 * GB,
    });
  });

  it('say nothing about the fit with no GPU reading, and report no GPU', async () => {
    const world = makeLlmHubWorld({ autoFill: true, gpuMb: null });
    qwen(world);
    await world.list({});
    await world.filler.settled();
    const { items, gpu } = await world.list({});
    expect(gpu).toBeNull();
    expect(items[0]?.fit).toBe('unknown');
    expect(items[0]).not.toHaveProperty('recommended');
  });

  it('use the size fallback of the estimate until the header is cached', async () => {
    const world = makeLlmHubWorld();
    const detailed = qwen(world);
    await world.cache.putRepo(QWEN, { at: world.clock.now().getTime(), data: { repo: detailed } });
    const { items } = await world.list({});
    // Without the header the estimate guesses the cache from the file size: still green on 12 GB.
    expect(items[0]).toMatchObject({ fit: 'full', vision: true });
    expect(items[0]?.recommended?.needMb).toBe(world.need(3.5 * GB, 0.7 * GB, { facts: false }));
    expect(world.filled).toEqual([[QWEN]]);
  });

  it('drop a repo whose detail shows no runnable model file', async () => {
    const world = makeLlmHubWorld();
    world.seed({
      id: 'unsloth/heads',
      files: [{ path: 'mtp-Q4_K_M.gguf' }, { path: 'mmproj-F16.gguf' }],
    });
    const detailed = world.client.content.repos['unsloth/heads'];
    if (detailed === undefined) throw new Error('seed');
    await world.cache.putRepo('unsloth/heads', {
      at: world.clock.now().getTime(),
      data: { repo: detailed },
    });
    expect((await world.list({})).items).toEqual([]);
  });

  it('hands the filler the repos of the rows of the pages shown, shortlist first', async () => {
    const world = makeLlmHubWorld();
    qwen(world, 'bartowski/one', { downloads: 3 });
    qwen(world, 'bartowski/two', { downloads: 2 });
    qwen(world, 'bartowski/three', { downloads: 1 });
    qwen(world, QWEN, { downloads: 1 });
    await world.list({ limit: 2 });
    await world.list({ limit: 1, cursor: 2 });
    expect(world.filled).toEqual([
      [QWEN, 'bartowski/one'],
      [QWEN, 'bartowski/one', 'bartowski/two'],
    ]);
  });

  it('show the installed state of each quant and of the repo, and the queue’s', async () => {
    const world = makeLlmHubWorld({ autoFill: true });
    qwen(world);
    const q6 = world.file(QWEN, 'M-Q6_K.gguf');
    const q4 = world.file(QWEN, 'M-Q4_K_M.gguf');
    world.installed.files = [
      {
        id: 'hf/unsloth/Qwen3.5-4B-GGUF/M-Q6_K.gguf',
        bytes: q6.bytes,
        sha256: q6.sha256,
        repo: QWEN,
      },
    ];
    world.downloads.queue.set(`${QWEN}:M-Q4_K_M.gguf`, {
      state: 'downloading',
      received: 1,
      total: q4.bytes,
      percent: 50,
    });
    // the queue's own figure for the repo: a second file of the run is done, so it is not the file's own
    world.downloads.runs.set(QWEN, { received: 7, total: q4.bytes + 6, percent: 3 });
    await world.list({});
    await world.filler.settled();
    const detail = await world.detail({ repo: QWEN });
    expect(detail.installed).toBe(true);
    expect(detail.quants.map((one) => [one.label, one.state.state])).toEqual([
      ['Q8_0', 'missing'],
      ['Q6_K', 'present'],
      ['Q4_K_M', 'downloading'],
    ]);
    expect(detail.quants[1]?.state).toEqual({
      state: 'present',
      name: 'hf/unsloth/Qwen3.5-4B-GGUF/M-Q6_K.gguf',
    });
    const [row] = (await world.list({})).items;
    expect(row?.installed).toBe(true);
    expect(row?.download).toEqual({ received: 7, total: q4.bytes + 6, percent: 3 });
  });

  it('flags the repo installed from the origin alone', async () => {
    const world = makeLlmHubWorld();
    qwen(world);
    world.installed.files = [{ id: 'Qwen.gguf', bytes: 1, sha256: fakeSha('other'), repo: QWEN }];
    expect((await world.list({})).items[0]?.installed).toBe(true);
  });
});
