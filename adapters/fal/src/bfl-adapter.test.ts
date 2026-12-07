import { frameEstimate, inputName, RemoteJobPayloadSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { bflAdapters } from './index.ts';

import type { ModelAdapter, ResolvedImage, ResolvedJob } from '@onart/contracts';

/** The adapter of one endpoint of Black Forest Labs. */
const adapterOf = (endpoint: string): ModelAdapter => {
  const found = bflAdapters().find((adapter) => adapter.manifest.remote?.endpoint === endpoint);
  if (found === undefined) {
    throw new Error(`no adapter for ${endpoint}`);
  }
  return found;
};

const picture = (name: string): ResolvedImage =>
  ({
    ref: 'ast_0000000000',
    sha256: name.repeat(64).slice(0, 64),
    path: 'C:\\x\\a.png',
    width: 64,
    height: 64,
  }) satisfies ResolvedImage;

/** The part of a resolved job a payload is built from. */
const jobOf = (fields: Partial<ResolvedJob>): ResolvedJob =>
  ({
    promptResolved: 'a coin',
    seed: 9,
    width: 1024,
    height: 576,
    refs: [],
    ...fields,
  }) as unknown as ResolvedJob;

/** The input the adapter of `endpoint` builds for a job. */
const inputFor = (endpoint: string, fields: Partial<ResolvedJob> = {}) =>
  RemoteJobPayloadSchema.parse(adapterOf(endpoint).buildJob(jobOf(fields)).payload).input;

describe('the adapters of Black Forest Labs', () => {
  it('price a FLUX.2 [pro] frame of 1024 × 1024 at $0.03, a FLUX 3 frame by the tier its pixels fall in, and a size past the table at none', () => {
    const flux2 = adapterOf('flux-2-pro').manifest.remote?.price;
    const flux3 = adapterOf('flux-3-image').manifest.remote?.price;

    expect(flux2 && frameEstimate(flux2, { width: 1024, height: 1024 })).toBe(0.03);
    expect(flux2 && frameEstimate(flux2, { width: 1536, height: 1024 })).toBe(0.045);
    expect(flux3 && frameEstimate(flux3, { width: 1024, height: 1024 })).toBe(0.048);
    expect(flux3 && frameEstimate(flux3, { width: 1280, height: 1280 })).toBe(0.07);
    expect(flux3 && frameEstimate(flux3, { width: 4096, height: 4096 })).toBeUndefined();
  });

  it('price a FLUX 3.1 frame by its mode, fast when none is named, and leave Kontext with no price', () => {
    const flux31 = adapterOf('flux-3.1-image').manifest.remote?.price;
    const frame = { width: 1024, height: 1024 };

    expect(flux31 && frameEstimate(flux31, frame)).toBe(0.015);
    expect(flux31 && frameEstimate(flux31, { ...frame, params: { mode: 'fast' } })).toBe(0.015);
    expect(flux31 && frameEstimate(flux31, { ...frame, params: { mode: 'quality' } })).toBe(0.03);
    expect(adapterOf('flux-kontext-pro').manifest.remote?.price).toBeUndefined();
  });

  it('send the size, seed and PNG a model takes, a ratio alone to Kontext, and the base, references and mask of a repaint by name with the field they ride in', () => {
    expect(inputFor('flux-2-pro')).toEqual({
      prompt: 'a coin',
      width: 1024,
      height: 576,
      seed: 9,
      output_format: 'png',
    });
    expect(inputFor('flux-kontext-pro', { refs: [picture('a')] })).toEqual({
      prompt: 'a coin',
      aspect_ratio: '16:9',
      seed: 9,
      output_format: 'png',
      references: [inputName(picture('a'))],
      referenceField: 'input_image',
    });
    expect(
      inputFor('flux-3.1-image', {
        init: picture('b'),
        refs: [picture('a')],
        mask: picture('c'),
        params: { mode: 'quality' },
      }),
    ).toEqual({
      prompt: 'a coin',
      width: 1024,
      height: 576,
      output_format: 'png',
      mode: 'quality',
      references: [inputName(picture('b')), inputName(picture('a'))],
      referenceField: 'images',
      mask: inputName(picture('c')),
    });
  });
});
