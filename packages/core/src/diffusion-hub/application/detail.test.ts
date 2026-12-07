import { describe, expect, it } from 'vitest';

import { detailedRepo, hubError, makeDiffusionHubWorld, must } from '../../testing/index.ts';

const CARD = 'black-forest-labs/FLUX.1-dev';
const MODEL = {
  id: 'flux',
  label: 'FLUX.1',
  maker: 'Black Forest Labs',
  params: '12B',
  card: CARD,
};

/** A world with one model whose card repo has a commit, a README and two pictures. */
function worldWithCard() {
  const world = makeDiffusionHubWorld({ models: [MODEL] });
  world.client.content.repos[CARD] = detailedRepo(CARD, {
    siblings: [
      { path: 'images/one.png' },
      { path: 'images/two.jpg' },
      { path: 'flux.safetensors' },
    ],
  });
  world.client.content.readmes[CARD] = '# FLUX.1\n\nA text-to-image model. Use it for pictures.';
  return world;
}

describe('makeDiffusionDetail', () => {
  it('answers the row, the catalog description, the README and the card pictures', async () => {
    const world = worldWithCard();
    const detail = await world.detail({ id: 'flux' });
    expect(detail).toMatchObject({
      id: 'flux',
      label: 'FLUX.1',
      card: CARD,
      description: 'FLUX.1, a test model.',
      fetch: { state: 'fresh' },
    });
    expect(detail.readme).toContain('A text-to-image model.');
    expect(detail.images).toHaveLength(2);
    const [first] = detail.images;
    expect(first?.thumb).toMatch(/^\/hub\/images\/[0-9a-f]{32}$/);
    expect(first?.original).toMatch(
      /^https:\/\/huggingface\.co\/black-forest-labs\/FLUX\.1-dev\/resolve\/[0-9a-f]{40}\/images\//,
    );
  });

  it('carries the GPU and the RAM its fit was judged with, null when there is no reading', async () => {
    const read = await worldWithCard().detail({ id: 'flux' });
    expect(read.gpu?.totalMb).toBeGreaterThan(0);
    expect(read.ramMb).toBeGreaterThan(0);
    const bare = makeDiffusionHubWorld({ models: [MODEL], gpuMb: null, ramMb: null });
    bare.client.content.repos[CARD] = detailedRepo(CARD, { siblings: [] });
    const none = await bare.detail({ id: 'flux' });
    expect([none.gpu, none.ramMb]).toEqual([null, null]);
  });

  it('registers each picture with the index, so the studio will serve exactly those keys', async () => {
    const world = worldWithCard();
    const detail = await world.detail({ id: 'flux' });
    for (const image of detail.images) {
      const key = image.thumb.split('/').at(-1) ?? '';
      expect(world.thumbs.urlOf(key)).toBe(image.original);
    }
  });

  it('caches the card by its commit: a second look fetches the repo and the README once', async () => {
    const world = worldWithCard();
    await world.detail({ id: 'flux' });
    await world.detail({ id: 'flux' });
    expect(world.client.calls.filter((call) => call.startsWith('repo:'))).toEqual([`repo:${CARD}`]);
    expect(world.client.calls.filter((call) => call.startsWith('readme:'))).toEqual([
      `readme:${CARD}`,
    ]);
  });

  it('refetches the card when the cached one is over a day old', async () => {
    const world = worldWithCard();
    await world.detail({ id: 'flux' });
    world.clock.set('2026-10-21T11:00:00.000Z');
    await world.detail({ id: 'flux' });
    expect(world.client.calls.filter((call) => call.startsWith('repo:'))).toHaveLength(2);
  });

  it('keeps the committed thumbnail on the row, ahead of the card pictures', async () => {
    const world = worldWithCard();
    world.committed.flux = `/hub/images/${'a'.repeat(32)}`;
    const detail = await world.detail({ id: 'flux' });
    expect(detail.thumb).toBe(`/hub/images/${'a'.repeat(32)}`);
    expect(detail.images.map((image) => image.thumb)).not.toContain(detail.thumb);
  });

  it('answers the row alone when the network is down and nothing is cached', async () => {
    const world = worldWithCard();
    world.committed.flux = `/hub/images/${'a'.repeat(32)}`;
    world.client.fail(hubError('offline'));
    const detail = await world.detail({ id: 'flux' });
    expect(detail).toMatchObject({
      id: 'flux',
      thumb: `/hub/images/${'a'.repeat(32)}`,
      readme: '',
      images: [],
    });
    expect(detail.fetch.state).toBe('offline');
    expect(detail.fetch.retryAt).toBeDefined();
    expect(detail.fetch).not.toHaveProperty('fetchedAt');
  });

  it('serves the old card with the failure when a refresh fails', async () => {
    const world = worldWithCard();
    await world.detail({ id: 'flux' });
    world.clock.set('2026-10-21T11:00:00.000Z');
    world.client.fail(
      hubError('rate-limited', { retryAt: Date.parse('2026-10-21T12:00:00.000Z') }),
    );
    const detail = await world.detail({ id: 'flux' });
    expect(detail.images).toHaveLength(2);
    expect(detail.fetch).toMatchObject({
      state: 'rate-limited',
      retryAt: '2026-10-21T12:00:00.000Z',
    });
    expect(detail.fetch.fetchedAt).toBeDefined();
  });

  it('reports a gated card as a failure and still answers the row', async () => {
    const world = worldWithCard();
    world.client.fail(hubError('gated'));
    const detail = await world.detail({ id: 'flux' });
    expect(detail.fetch.state).toBe('failed');
    expect(detail.label).toBe('FLUX.1');
  });

  it("does not hide an error that is not the hub's", async () => {
    const world = worldWithCard();
    world.client.fail(new Error('boom'));
    await expect(world.detail({ id: 'flux' })).rejects.toThrow('boom');
  });

  it('has no card to fetch for a model without catalog.card', async () => {
    const world = makeDiffusionHubWorld({ models: [{ id: 'bare' }] });
    const detail = await world.detail({ id: 'bare' });
    expect(detail).toMatchObject({ readme: '', images: [], fetch: { state: 'fresh' } });
    expect(world.client.calls).toEqual([]);
  });

  it('keeps a long README whole up to the card cap, cut at a word', async () => {
    const world = worldWithCard();
    world.client.content.readmes[CARD] = 'Word '.repeat(6000);
    const detail = await world.detail({ id: 'flux' });
    expect(detail.readme.length).toBeLessThanOrEqual(20_000);
    expect(detail.readme.length).toBeGreaterThan(19_900);
  });

  it('refuses a model that is not in the catalog, with NOT_FOUND', async () => {
    const world = worldWithCard();
    await expect(world.detail({ id: 'nope' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it("carries the three levels of parameters: recommended, the user's departures, and the two merged", async () => {
    const world = worldWithCard();
    const plain = await world.detail({ id: 'flux' });
    expect(plain.recommended).toMatchObject({
      cfg: 4,
      sampler: 'euler',
      scheduler: 'simple',
      profiles: { standard: { steps: 24, longSide: 1024 }, sketch: { steps: 20, longSide: 512 } },
    });
    expect(plain.overrides).toEqual({});
    expect(plain.effective).toEqual(plain.recommended);

    world.params.flux = { cfg: 7, profiles: { standard: { steps: 40 } } };
    const changed = await world.detail({ id: 'flux' });
    expect(changed.recommended).toEqual(plain.recommended);
    expect(changed.overrides).toEqual({ cfg: 7, profiles: { standard: { steps: 40 } } });
    expect(changed.effective).toMatchObject({
      cfg: 7,
      sampler: 'euler',
      profiles: { standard: { steps: 40, longSide: 1024 }, detail: { steps: 20, longSide: 1536 } },
    });
  });

  it('answers the same row the catalog lists', async () => {
    const world = worldWithCard();
    world.presence.have('flux', 'vae', 'only');
    const [listed] = (await world.catalog({})).items;
    expect(await world.detail({ id: 'flux' })).toMatchObject(must(listed));
  });
});
