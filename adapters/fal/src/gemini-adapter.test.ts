import { frameEstimate, inputName, RemoteJobPayloadSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { geminiAdapters } from './index.ts';

import type { ModelAdapter, ResolvedImage, ResolvedJob } from '@onart/contracts';

/** The adapter of one model of Google Gemini. */
const adapterOf = (endpoint: string): ModelAdapter => {
  const found = geminiAdapters().find((adapter) => adapter.manifest.remote?.endpoint === endpoint);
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

describe('the adapters of Google Gemini', () => {
  it('price a Nano Banana Pro frame of 2048 × 2048 at $0.134, by the tier its long side falls in, and a size past the largest tier at none', () => {
    const pro = adapterOf('gemini-3-pro-image').manifest.remote?.price;
    const flash = adapterOf('gemini-3.1-flash-image').manifest.remote?.price;

    expect(pro && frameEstimate(pro, { width: 2048, height: 2048 })).toBe(0.134);
    expect(pro && frameEstimate(pro, { width: 4096, height: 2048 })).toBe(0.24);
    expect(flash && frameEstimate(flash, { width: 512, height: 512 })).toBe(0.045);
    expect(flash && frameEstimate(flash, { width: 1536, height: 1024 })).toBe(0.101);
    expect(flash && frameEstimate(flash, { width: 5000, height: 2000 })).toBeUndefined();
  });

  it('hold no price for the model whose price Google has not published, and take no mask', () => {
    const lite = adapterOf('gemini-3.1-flash-lite-image').manifest;

    expect(lite.remote?.price).toBeUndefined();
    expect(Object.keys(lite.modes)).not.toContain('inpaint');
    expect(Object.values(lite.modes).some((mode) => mode.mask === true)).toBe(false);
  });

  it('send the ratio nearest to the frame and the smallest size tier that covers its long side, else the largest', () => {
    expect(inputFor('gemini-nano-banana-2.1')).toEqual({
      prompt: 'a coin',
      aspectRatio: '16:9',
      imageSize: '1K',
      seed: 9,
    });
    expect(inputFor('gemini-nano-banana-2.1', { width: 1600, height: 640 })).toMatchObject({
      aspectRatio: '21:9',
      imageSize: '2K',
    });
    expect(inputFor('gemini-nano-banana-2.1', { width: 400, height: 400 })).toMatchObject({
      aspectRatio: '1:1',
      imageSize: '1K',
    });
    expect(inputFor('gemini-2.5-flash-image', { width: 2048, height: 1024 })).toMatchObject({
      aspectRatio: '16:9',
      imageSize: '1K',
    });
  });

  it('send the base of a repaint and the references by name, in that order', () => {
    expect(
      inputFor('gemini-3-pro-image', { init: picture('b'), refs: [picture('a')] }),
    ).toMatchObject({ references: [inputName(picture('b')), inputName(picture('a'))] });
  });
});
