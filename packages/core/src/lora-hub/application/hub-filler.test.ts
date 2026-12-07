import { describe, expect, it } from 'vitest';

import { HUB_MODEL, fakeSha, hubError, makeHubWorld } from '../../testing/index.ts';

const settle = async (world: ReturnType<typeof makeHubWorld>): Promise<void> => {
  await world.filler.settled();
};

const raws = (world: ReturnType<typeof makeHubWorld>, ...ids: string[]) =>
  ids.map((id) => {
    const found = world.client.content.lists['fake/base-model']?.find((repo) => repo.id === id);
    if (found === undefined) {
      throw new Error(`no ${id}`);
    }
    return found;
  });

describe('the LoRA filler reads the headers of the first files', () => {
  it('reads only the first files’ headers, up to the cap', async () => {
    const world = makeHubWorld({ headerCap: 2 });
    world.seed({
      id: 'a/many',
      files: ['a', 'b', 'c', 'd'].map((name) => ({ path: `${name}.safetensors` })),
    });

    world.filler.enqueue(HUB_MODEL, raws(world, 'a/many'));
    await settle(world);

    expect(world.client.calls.filter((call) => call.startsWith('header:'))).toHaveLength(2);
    expect(world.changed).toEqual([HUB_MODEL]);
  });

  it('keeps a header that is no LoRA’s as an error, and goes on', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/odd', files: [{ path: 'a.safetensors' }, { path: 'b.safetensors' }] });
    world.client.content.headers['a/odd:a.safetensors'] = { not: 'a lora' };

    world.filler.enqueue(HUB_MODEL, raws(world, 'a/odd'));
    await settle(world);

    expect(world.cache.headers.get(fakeSha('a/odd/a.safetensors'))?.data).toEqual({
      error: 'Not a LoRA: the header lists no tensors',
    });
    expect(world.cache.headers.get(fakeSha('a/odd/b.safetensors'))?.data).toHaveProperty('header');
  });

  it.each([
    ['too-large', 'Not a LoRA: the header is too large'],
    ['format', 'Not a safetensors file'],
  ] as const)(
    'caches a header the client calls %s as the words the card shows',
    async (reason, error) => {
      const world = makeHubWorld();
      world.seed({ id: 'a/big' });
      // Only the header call fails: the repo detail is fetched first, then the failure is switched on.
      const original = world.client.header.bind(world.client);
      world.client.header = () => Promise.reject(hubError(reason));

      world.filler.enqueue(HUB_MODEL, raws(world, 'a/big'));
      await settle(world);
      world.client.header = original;

      expect(world.cache.headers.get(fakeSha('a/big/lora.safetensors'))?.data).toEqual({ error });
    },
  );
});
