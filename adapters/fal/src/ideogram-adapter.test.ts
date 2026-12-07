import { frameEstimate, inputName, RemoteJobPayloadSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { ideogramAdapters } from './index.ts';

import type { ModelAdapter, ResolvedImage, ResolvedJob } from '@onart/contracts';

/** The adapter of one endpoint of Ideogram. */
const adapterOf = (endpoint: string): ModelAdapter => {
  const found = ideogramAdapters().find(
    (adapter) => adapter.manifest.remote?.endpoint === endpoint,
  );
  if (found === undefined) {
    throw new Error(`no adapter for ${endpoint}`);
  }
  return found;
};

const GENERATE = 'generate/ideogram-4-6';
const EDIT = 'precise-edit/ideogram-4-6';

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

describe('the adapters of Ideogram', () => {
  it('price a frame by its quality and its tier of area, the medium rates when none is named, and a size no rate states at none', () => {
    const draws = adapterOf(GENERATE).manifest.remote?.price;
    const edits = adapterOf(EDIT).manifest.remote?.price;
    const square = { width: 1024, height: 1024 };
    const huge = { width: 3072, height: 3072 };

    expect(draws && frameEstimate(draws, square)).toBe(0.06);
    expect(draws && frameEstimate(draws, { ...square, params: { quality: 'high' } })).toBe(0.1);
    expect(draws && frameEstimate(draws, huge)).toBe(0.12);
    expect(
      draws && frameEstimate(draws, { ...huge, params: { quality: 'very low' } }),
    ).toBeUndefined();
    expect(edits && frameEstimate(edits, square)).toBe(0.22);
    expect(edits && frameEstimate(edits, huge)).toBe(0.6);
  });

  it('send the size and the quality as the service names them to a text call, and the base, references and mask of an edit by name at the high quality', () => {
    expect(inputFor(GENERATE, { params: { quality: 'very low' } })).toEqual({
      prompt: 'a coin',
      size: '1024x576',
      quality: 'very_low',
      seed: 9,
    });
    expect(inputFor(GENERATE)).toMatchObject({ quality: 'medium' });
    expect(
      inputFor(EDIT, { init: picture('b'), refs: [picture('a')], mask: picture('c') }),
    ).toEqual({
      prompt: 'a coin',
      quality: 'high',
      seed: 9,
      references: [inputName(picture('b')), inputName(picture('a'))],
      mask: inputName(picture('c')),
    });
  });
});
