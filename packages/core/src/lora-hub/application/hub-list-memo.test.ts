import { describe, expect, it, vi } from 'vitest';

import { HUB_MODEL, makeHubWorld } from '../../testing/index.ts';

describe('the built rows are kept for the pages', () => {
  it('reads the cache once for two page calls, and again after the data changed', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'a/one' });
    world.seed({ id: 'a/two' });
    const reads = vi.spyOn(world.cache, 'repo');
    await world.list({ model: HUB_MODEL, limit: 1 });
    expect(reads).toHaveBeenCalledTimes(2);
    const second = await world.list({ model: HUB_MODEL, limit: 1, cursor: 1 });
    expect(second.items).toHaveLength(1);
    // another sort and another narrowing of the same data read nothing either
    await world.list({ model: HUB_MODEL, sort: 'liked', narrow: 'one' });
    expect(reads).toHaveBeenCalledTimes(2);

    world.listChanged();
    await world.list({ model: HUB_MODEL, limit: 1 });
    expect(reads).toHaveBeenCalledTimes(4);
  });

  it('builds again once the filler has read more of the repos', async () => {
    const world = makeHubWorld({ autoFill: true });
    world.seed({ id: 'a/one' });
    expect((await world.list({ model: HUB_MODEL })).items[0]?.files).toBeUndefined();
    await world.filler.settled();
    expect((await world.list({ model: HUB_MODEL })).items[0]?.files).toBeDefined();
  });
});
