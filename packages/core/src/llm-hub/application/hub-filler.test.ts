import { describe, expect, it } from 'vitest';

import { fakeSha, hubError, makeLlmHubWorld } from '../../testing/index.ts';

const GB = 1_000_000_000;

type World = ReturnType<typeof makeLlmHubWorld>;

const repoOf = (world: World, id: string) => {
  const found = world.client.content.lists[`author:${id.split('/')[0] ?? ''}`]?.find(
    (repo) => repo.id === id,
  );
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
};

const seed = (
  world: World,
  id: string,
  over: Parameters<World['seed']>[0] extends infer S ? Partial<S> : never = {},
) =>
  world.seed({
    id,
    files: [
      { path: 'M-Q8_0.gguf', bytes: 4.5 * GB },
      { path: 'M-Q6_K.gguf', bytes: 3.5 * GB },
      { path: 'mmproj-F16.gguf', bytes: 0.7 * GB },
    ],
    ...over,
  });

describe('the filler reads details and one header per repo', () => {
  it('fetches the repo, then the header of the recommended-or-smallest quant by Range, and nothing twice', async () => {
    const world = makeLlmHubWorld();
    seed(world, 'bartowski/one');

    world.filler.enqueue([repoOf(world, 'bartowski/one')]);
    await world.filler.settled();
    world.filler.enqueue([repoOf(world, 'bartowski/one')]);
    await world.filler.settled();

    expect(world.client.calls).toEqual([
      'repo:bartowski/one',
      'range:bartowski/one:M-Q6_K.gguf:0-65535',
    ]);
    expect(world.cache.repos.get('bartowski/one')?.data.repo.sha).toBeDefined();
    expect(world.cache.headers.get(fakeSha('bartowski/one/M-Q6_K.gguf'))?.data).toMatchObject({
      complete: true,
    });
  });

  it('shares a header between repos that carry the same file', async () => {
    const world = makeLlmHubWorld();
    seed(world, 'bartowski/one');
    const sha = fakeSha('bartowski/one/M-Q6_K.gguf');
    await world.cache.putHeader(sha, {
      at: 1,
      data: { complete: true, facts: { architecture: 'qwen35' } },
    });

    world.filler.enqueue([repoOf(world, 'bartowski/one')]);
    await world.filler.settled();

    expect(world.client.calls).toEqual(['repo:bartowski/one']);
  });

  it('reads 256 KiB when the first 64 KiB ended inside the metadata', async () => {
    const world = makeLlmHubWorld();
    seed(world, 'bartowski/one', { padding: 100_000 });

    world.filler.enqueue([repoOf(world, 'bartowski/one')]);
    await world.filler.settled();

    expect(world.client.calls.slice(1)).toEqual([
      'range:bartowski/one:M-Q6_K.gguf:0-65535',
      'range:bartowski/one:M-Q6_K.gguf:0-262143',
    ]);
    expect(world.cache.headers.get(fakeSha('bartowski/one/M-Q6_K.gguf'))?.data).toMatchObject({
      complete: true,
    });
  });

  it('keeps a header that stays incomplete after 256 KiB, and does not ask again', async () => {
    const world = makeLlmHubWorld();
    seed(world, 'bartowski/one', { padding: 300_000 });

    world.filler.enqueue([repoOf(world, 'bartowski/one')]);
    await world.filler.settled();
    world.filler.enqueue([repoOf(world, 'bartowski/one')]);
    await world.filler.settled();

    expect(world.client.calls.filter((call) => call.startsWith('range:'))).toHaveLength(2);
    expect(world.cache.headers.get(fakeSha('bartowski/one/M-Q6_K.gguf'))?.data).toEqual({
      complete: false,
    });
  });

  it('does not read twice when a short file ended', async () => {
    const world = makeLlmHubWorld();
    seed(world, 'bartowski/one', { truncateTo: 50 });

    world.filler.enqueue([repoOf(world, 'bartowski/one')]);
    await world.filler.settled();

    expect(world.client.calls.filter((call) => call.startsWith('range:'))).toHaveLength(1);
  });

  it('caches a file it cannot make sense of as incomplete and goes on', async () => {
    const world = makeLlmHubWorld();
    seed(world, 'bartowski/one');
    const sha = fakeSha('bartowski/one/M-Q6_K.gguf');
    // The server ignored Range and sent the whole file: the client says `too-large`.
    world.client.rangeBytes = () => Promise.reject(hubError('too-large'));

    world.filler.enqueue([repoOf(world, 'bartowski/one')]);
    await world.filler.settled();

    expect(world.cache.headers.get(sha)?.data).toEqual({ complete: false });
  });

  it('reads the header of a split quant from its first part', async () => {
    const world = makeLlmHubWorld();
    world.seed({
      id: 'bartowski/split',
      files: [{ path: 'M-Q4_K_M-00001-of-00002.gguf' }, { path: 'M-Q4_K_M-00002-of-00002.gguf' }],
    });

    world.filler.enqueue([repoOf(world, 'bartowski/split')]);
    await world.filler.settled();

    expect(world.client.calls).toEqual([
      'repo:bartowski/split',
      'range:bartowski/split:M-Q4_K_M-00001-of-00002.gguf:0-65535',
    ]);
  });
});
