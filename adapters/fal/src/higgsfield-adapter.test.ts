import { RemoteJobPayloadSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { higgsfieldAdapters } from './index.ts';
import { HIGGSFIELD_ROWS } from './higgsfield-rows.ts';

import type { ModelAdapter, ResolvedJob } from '@onart/contracts';

const adapterOf = (endpoint: string): ModelAdapter => {
  const found = higgsfieldAdapters().find(
    (adapter) => adapter.manifest.remote?.endpoint === endpoint,
  );
  if (found === undefined) {
    throw new Error(`no adapter for ${endpoint}`);
  }
  return found;
};

/** The input the adapter of `endpoint` builds for a frame of `width` × `height` and the seed `seed`. */
const inputFor = (endpoint: string, width: number, height: number, seed = 9) =>
  RemoteJobPayloadSchema.parse(
    adapterOf(endpoint).buildJob({
      promptResolved: 'a coin',
      seed,
      width,
      height,
      refs: [],
    } as unknown as ResolvedJob).payload,
  ).input;

describe('the adapters of Higgsfield', () => {
  it('send the listed ratio and the tier nearest to the frame, one image a call, and fold the seed into the range of the model’s schema', () => {
    expect(inputFor('higgsfield-ai/soul/standard', 1920, 1080)).toEqual({
      prompt: 'a coin',
      batch_size: 1,
      aspect_ratio: '16:9',
      resolution: '1080p',
      seed: 9,
    });
    expect(inputFor('higgsfield-ai/soul/v2/standard', 1024, 1024, 3_000_000)).toMatchObject({
      resolution: '720p',
      seed: 1_000_000,
    });
    expect(inputFor('alibaba/qwen-image-3/text-to-image', 1536, 2304)).toMatchObject({
      aspect_ratio: '2:3',
      resolution: '2k',
    });
    expect(inputFor('xai/grok-imagine-image-2.0', 1024, 1024)).toEqual({
      prompt: 'a coin',
      aspect_ratio: '1:1',
      resolution: '1k',
    });
  });

  it('hold every row to its own page: a read day, no list price, a seed only where the schema has one, and one model id each', () => {
    const adapters = higgsfieldAdapters();
    expect(HIGGSFIELD_ROWS.every((row) => row.source.read === '2026-12-05')).toBe(true);
    expect(adapters.every((adapter) => adapter.manifest.remote?.price === undefined)).toBe(true);
    expect(adapterOf('ideogram/v4.0').manifest.features.seed).toBe(false);
    expect(adapterOf('z-image/turbo').manifest.features.seed).toBe(true);
    expect(new Set(adapters.map((adapter) => adapter.manifest.id)).size).toBe(
      HIGGSFIELD_ROWS.length,
    );
  });
});
