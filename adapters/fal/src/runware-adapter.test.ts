import { frameEstimate, inputName, RemoteJobPayloadSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { runwareAdapters } from './index.ts';

import type { ModelAdapter, ResolvedImage, ResolvedJob } from '@onart/contracts';

/** The adapter of one AIR id of Runware. */
const adapterOf = (model: string): ModelAdapter => {
  const found = runwareAdapters().find((adapter) => adapter.manifest.remote?.endpoint === model);
  if (found === undefined) {
    throw new Error(`no adapter for ${model}`);
  }
  return found;
};

const picture: ResolvedImage = {
  ref: 'ast_0000000000',
  sha256: 'a'.repeat(64),
  path: 'C:\\x\\a.png',
  width: 64,
  height: 64,
};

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

describe('the adapters of Runware', () => {
  it('price a frame by the first measured size that holds it, a size past the table and a frame with references at none', () => {
    const klein = adapterOf('bfl:flux@3-image-klein').manifest.remote?.price;

    expect(klein && frameEstimate(klein, { width: 1024, height: 1024 })).toBe(0.0024);
    expect(klein && frameEstimate(klein, { width: 1536, height: 1024 })).toBe(0.0132);
    expect(klein && frameEstimate(klein, { width: 4096, height: 4096 })).toBe(0.0971);
    expect(klein && frameEstimate(klein, { width: 4096, height: 4352 })).toBeUndefined();
    expect(
      klein && frameEstimate(klein, { width: 1024, height: 1024, refs: [picture] }),
    ).toBeUndefined();
  });

  it('send the prompt, the size and the seed a model takes, with the references by name, and no field the studio has no control for', () => {
    const build = (model: string, fields: Partial<ResolvedJob>) =>
      RemoteJobPayloadSchema.parse(adapterOf(model).buildJob(jobOf(fields)).payload);

    expect(build('bfl:flux@3-image-klein', { refs: [picture] })).toEqual({
      endpoint: 'bfl:flux@3-image-klein',
      input: {
        positivePrompt: 'a coin',
        width: 1024,
        height: 576,
        seed: 9,
        references: [inputName(picture)],
      },
    });
    expect(build('runware:z-image@turbo', { refs: [picture] }).input).not.toHaveProperty(
      'references',
    );
  });
});
