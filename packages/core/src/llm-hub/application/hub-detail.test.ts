import { AppError } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { fakeSha, hubError, makeLlmHubWorld } from '../../testing/index.ts';
import { makeLlmHubDetail } from './hub-detail.ts';
import { makeLlmListSource } from './list-source.ts';

const GB = 1_000_000_000;
const QWEN = 'unsloth/Qwen3.5-4B-GGUF';

type World = ReturnType<typeof makeLlmHubWorld>;

const seedQwen = (
  world: World,
  over: Parameters<World['seed']>[0] extends infer S ? Partial<S> : never = {},
) =>
  world.seed({
    id: QWEN,
    files: [
      { path: 'M-Q8_0.gguf', bytes: 4.5 * GB },
      { path: 'M-Q6_K.gguf', bytes: 3.5 * GB },
      { path: 'M-Q4_K_M.gguf', bytes: 2.8 * GB },
      { path: 'M-Q5_K_M-00001-of-00002.gguf', bytes: 2 * GB },
      { path: 'mmproj-F16.gguf', bytes: 0.7 * GB },
      { path: 'mmproj-BF16.gguf', bytes: 0.8 * GB },
      { path: 'mtp-Q4.gguf', bytes: 1 },
    ],
    listed: { license: 'apache-2.0', likes: 12 },
    readme: '---\nlicense: apache-2.0\n---\n# Qwen3.5\n\nA small model.',
    ...over,
  });

describe('the card', () => {
  it('shows the repo at its commit with every quant judged, the projectors and the profile', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    await world.list({});
    const detail = await world.detail({ repo: QWEN });

    expect(detail).toMatchObject({
      repo: QWEN,
      author: 'unsloth',
      name: 'Qwen3.5-4B-GGUF',
      revision: world.client.content.repos[QWEN]?.sha,
      url: `https://huggingface.co/${QWEN}`,
      license: 'apache-2.0',
      likes: 12,
      profile: 'qwen35',
      architecture: 'qwen35',
      params: '4B',
      vision: true,
      quantCount: 4,
      fit: 'full',
      installed: false,
      curated: { order: 0 },
      trusted: true,
      readme: 'Qwen3.5\n\nA small model.',
    });
    expect(
      detail.quants.map((one) => [one.label, one.fit ?? null, one.recommended ?? null]),
    ).toEqual([
      ['Q8_0', 'full', null],
      ['Q6_K', 'full', true],
      ['Q4_K_M', 'full', null],
      ['Q5_K_M', null, null],
    ]);
    expect(detail.quants.find((one) => one.label === 'Q5_K_M')?.split).toBe(true);
    expect(detail.projectors.map((one) => [one.label, one.recommended ?? null])).toEqual([
      ['F16', true],
      ['BF16', null],
    ]);
    expect(detail.recommended?.path).toBe('M-Q6_K.gguf');
    expect(detail.fetch.state).toBe('fresh');
  });

  it('reads the header of the quant the filler would, once, and judges the exact need with it', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    await world.list({});
    await world.detail({ repo: QWEN });
    const detail = await world.detail({ repo: QWEN });

    expect(world.client.calls.filter((call) => call.startsWith('range:'))).toEqual([
      `range:${QWEN}:M-Q6_K.gguf:0-65535`,
    ]);
    expect(world.client.calls.filter((call) => call === `repo:${QWEN}`)).toHaveLength(1);
    expect(detail.recommended?.needMb).toBe(world.need(3.5 * GB, 0.7 * GB));
  });

  it('describes the model by its base model’s README when the card names one', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world, { detailed: { baseModel: 'Qwen/Qwen3.5-4B' } });
    world.client.content.readmes['Qwen/Qwen3.5-4B'] = '# The real card\n\nBy Qwen.';
    await world.list({});
    const first = await world.detail({ repo: QWEN });
    await world.detail({ repo: QWEN });

    expect(first.readme).toBe('The real card\n\nBy Qwen.');
    expect(world.client.calls.filter((call) => call.startsWith('readme:'))).toEqual([
      'readme:Qwen/Qwen3.5-4B',
    ]);
  });

  it('falls back to the repo’s own README when the base model has none, or names no repo', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world, { detailed: { baseModel: 'Qwen/Qwen3.5-4B' } });
    await world.list({});
    expect((await world.detail({ repo: QWEN })).readme).toBe('Qwen3.5\n\nA small model.');

    const other = makeLlmHubWorld();
    seedQwen(other, { detailed: { baseModel: 'not a repo id' } });
    await other.list({});
    await other.detail({ repo: QWEN });
    expect(other.client.calls.filter((call) => call.startsWith('readme:'))).toEqual([
      `readme:${QWEN}`,
    ]);
  });

  it('answers with an empty description when there is no README at all', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    world.client.content.readmes = {};
    await world.list({});
    expect((await world.detail({ repo: QWEN })).readme).toBe('');
  });

  it('keeps the README of a failed fetch out of the cache and tries again next time', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    await world.list({});
    world.client.content.readmes = {};
    const original = world.client.readme.bind(world.client);
    let fail = true;
    world.client.readme = (...args) =>
      fail ? Promise.reject(hubError('offline')) : original(...args);
    expect((await world.detail({ repo: QWEN })).readme).toBe('');
    fail = false;
    world.client.content.readmes[QWEN] = 'Back.';
    expect((await world.detail({ repo: QWEN })).readme).toBe('Back.');
  });

  it('finds a repo a wide search showed, and refuses one nothing listed', async () => {
    const world = makeLlmHubWorld();
    world.seed({
      id: 'stranger/abl-GGUF',
      files: [{ path: 'M-Q4_K_M.gguf', bytes: 2 * GB }],
      via: 'search:abl',
    });
    await expect(world.detail({ repo: 'stranger/abl-GGUF' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await world.list({ search: 'abl' });
    expect((await world.detail({ repo: 'stranger/abl-GGUF' })).trusted).toBe(false);
    await expect(world.detail({ repo: 'nobody/never-listed' })).rejects.toBeInstanceOf(AppError);
  });

  it('opens a card again after a restart: the repo a search showed and whose card was opened is found in the cache, one nothing listed still is not', async () => {
    const world = makeLlmHubWorld();
    world.seed({
      id: 'stranger/abl-GGUF',
      files: [{ path: 'M-Q4_K_M.gguf', bytes: 2 * GB }],
      via: 'search:abl',
    });
    await world.list({ search: 'abl' });
    const first = await world.detail({ repo: 'stranger/abl-GGUF' });

    // a new studio over the same cache: nothing of the search is in memory
    const { client, cache, clock, installed, downloads, gpu, memory, filler } = world;
    const restarted = makeLlmHubDetail({
      ...{ client, cache, clock, installed, downloads, gpu, memory, filler },
      source: makeLlmListSource({ client, cache, clock }),
    });

    expect(await restarted({ repo: 'stranger/abl-GGUF' })).toMatchObject({
      repo: 'stranger/abl-GGUF',
      revision: first.revision,
      trusted: false,
    });
    await expect(restarted({ repo: 'nobody/never-listed' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('answers without the header, and hands the repo to the filler, when the header cannot be read', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    await world.list({});
    const original = world.client.rangeBytes.bind(world.client);
    world.client.rangeBytes = () => Promise.reject(hubError('offline'));
    const detail = await world.detail({ repo: QWEN });

    expect(detail.recommended?.needMb).toBe(world.need(3.5 * GB, 0.7 * GB, { facts: false }));
    world.client.rangeBytes = original;
    await world.filler.settled();
    expect(world.cache.headers.has(fakeSha(`${QWEN}/M-Q6_K.gguf`))).toBe(true);
  });

  it('marks a quant present by its hash and the repo installed', async () => {
    const world = makeLlmHubWorld();
    seedQwen(world);
    await world.list({});
    const q4 = world.file(QWEN, 'M-Q4_K_M.gguf');
    world.installed.files = [{ id: 'my/own/name.gguf', bytes: q4.bytes, sha256: q4.sha256 }];
    const detail = await world.detail({ repo: QWEN });
    expect(detail.quants.find((one) => one.label === 'Q4_K_M')?.state).toEqual({
      state: 'present',
      name: 'my/own/name.gguf',
      byHand: true,
    });
    expect(detail.installed).toBe(true);
  });
});
