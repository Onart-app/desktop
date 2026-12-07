import { RemoteJobPayloadSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { replicateAdapters } from './index.ts';

import type { ModelAdapter, ResolvedJob } from '@onart/contracts';

const adapterOf = (endpoint: string): ModelAdapter => {
  const found = replicateAdapters().find(
    (adapter) => adapter.manifest.remote?.endpoint === endpoint,
  );
  if (found === undefined) {
    throw new Error(`no adapter for ${endpoint}`);
  }
  return found;
};

/** The input the adapter of `endpoint` builds for a 1920 × 1080 frame. */
const inputFor = (endpoint: string) =>
  RemoteJobPayloadSchema.parse(
    adapterOf(endpoint).buildJob({
      promptResolved: 'a coin',
      seed: 9,
      width: 1920,
      height: 1080,
      refs: [],
    } as unknown as ResolvedJob).payload,
  ).input;

describe('the adapters of Replicate', () => {
  it('send the size as each model’s schema takes it: its width and height, the nearest listed ratio, or the nearest listed size, with the seed only where the model has one', () => {
    expect(inputFor('black-forest-labs/flux-1.1-pro')).toEqual({
      prompt: 'a coin',
      aspect_ratio: 'custom',
      output_format: 'png',
      width: 1920,
      height: 1080,
      seed: 9,
    });
    expect(inputFor('black-forest-labs/flux-schnell')).toMatchObject({
      aspect_ratio: '16:9',
      megapixels: '1',
      seed: 9,
    });
    expect(inputFor('recraft-ai/recraft-v3')).toEqual({ prompt: 'a coin', size: '1820x1024' });
    expect(inputFor('bytedance/seedream-4.5')).toEqual({
      prompt: 'a coin',
      size: 'custom',
      width: 1920,
      height: 1080,
    });
  });

  it('hold every row to the bounds of its schema and give each a price per image', () => {
    expect(adapterOf('black-forest-labs/flux-1.1-pro').manifest.limits).toMatchObject({
      minSide: 256,
      maxSide: 1440,
    });
    expect(adapterOf('bytedance/seedream-4.5').manifest.limits).toMatchObject({
      minSide: 1024,
      maxSide: 4096,
    });
    expect(
      replicateAdapters().every((adapter) => adapter.manifest.remote?.price?.unit === 'image'),
    ).toBe(true);
  });
});
