/**
 * The `models` section of `config.json` after a change: the merge per model, role and field that
 * leaves only departures in the file, and the refusal of a choice the registry cannot honour. Pure functions over the real
 * Qwen manifest, no studio. `settings-sections-api.test.ts` proves the section reaches `settings.set`.
 */
import { describe, expect, it } from 'vitest';

import { modelsFile, paramsRefusal, variantRefusal } from './settings-models.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

import type { ManifestOf } from './settings-models.ts';

const MODEL = 'qwen-image-2.1';
const DIFFUSION = 'diffusion';
const ENCODER = 'textEncoder';
const manifestOf: ManifestOf = (id) => (id === MODEL ? qwenImage21Adapter.manifest : undefined);

/** The `variants` table after one change over `stored`. */
const variantsAfter = (stored: object | undefined, roles: Record<string, string | null>) =>
  modelsFile(stored, { variants: { [MODEL]: roles } }, manifestOf);

describe('modelsFile: variants', () => {
  it('merges per role, keeps the other models and keys, and replaces a stale stored id', () => {
    const stored = {
      variants: { other: { vae: 'q8' }, [MODEL]: { [DIFFUSION]: 'gone' } },
      keep: 1,
    };

    const first = variantsAfter(stored, { [DIFFUSION]: 'bf16' });
    expect(first).toEqual({
      variants: { other: { vae: 'q8' }, [MODEL]: { [DIFFUSION]: 'bf16' } },
      keep: 1,
    });

    expect(variantsAfter(first, { [ENCODER]: 'w4a8' })).toMatchObject({
      variants: { [MODEL]: { [DIFFUSION]: 'bf16', [ENCODER]: 'w4a8' } },
    });
  });

  it('keeps a role set to its manifest default (a choice, not the fit pick), drops one set to null, and the model when it has none left', () => {
    const stored = { variants: { [MODEL]: { [DIFFUSION]: 'bf16', [ENCODER]: 'w4a8' } } };

    const half = variantsAfter(stored, { [DIFFUSION]: 'int8_convrot' });
    expect(half).toEqual({
      variants: { [MODEL]: { [DIFFUSION]: 'int8_convrot', [ENCODER]: 'w4a8' } },
    });
    expect(variantsAfter(stored, { [DIFFUSION]: null })).toEqual({
      variants: { [MODEL]: { [ENCODER]: 'w4a8' } },
    });
    expect(variantsAfter(half, { [DIFFUSION]: null, [ENCODER]: null, nothing: null })).toEqual({
      variants: {},
    });
  });
});

describe('variantRefusal', () => {
  const choose = (model: string, roles: Record<string, string | null>) =>
    variantRefusal({ variants: { [model]: roles } }, manifestOf);

  it.each([
    { what: 'a model that is not there', model: 'ghost', role: DIFFUSION, variant: 'bf16' },
    { what: 'a role the model has no files for', model: MODEL, role: 'clip', variant: 'bf16' },
    { what: 'a variant the role does not list', model: MODEL, role: DIFFUSION, variant: 'q2' },
  ])('refuses $what, naming the key, the model, the role and the variant', (row) => {
    const { model, role, variant } = row;
    expect(choose(model, { [role]: variant })).toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'models.variants', model, role, variant },
    });
  });

  it('judges nothing that is cleared with null, and nothing at all without a change', () => {
    expect(choose(MODEL, { [DIFFUSION]: null })).toBeUndefined();
    expect(variantRefusal(undefined, manifestOf)).toBeUndefined();
  });
});

describe('modelsFile: params', () => {
  // a manifest that recommends the euler sampler, so a value equal to it is no departure
  const withSampler: ManifestOf = (id) =>
    id === MODEL
      ? {
          ...qwenImage21Adapter.manifest,
          defaults: { ...qwenImage21Adapter.manifest.defaults, sampler: 'euler' },
        }
      : undefined;
  const paramsAfter = (stored: object | undefined, change: object | null) =>
    modelsFile(stored, { params: { [MODEL]: change as never } }, withSampler);

  it('merges per field, drops a value that equals the recommendation or is null, and a model left empty', () => {
    const one = paramsAfter({}, { sampler: 'ddim' });
    const two = paramsAfter(one, { scheduler: 'karras' });
    expect(two).toEqual({ params: { [MODEL]: { sampler: 'ddim', scheduler: 'karras' } } });

    expect(paramsAfter(two, { sampler: 'euler' })).toEqual({
      params: { [MODEL]: { scheduler: 'karras' } },
    });
    expect(paramsAfter(two, { sampler: null, scheduler: null })).toEqual({ params: {} });
    expect(paramsAfter(two, null)).toEqual({ params: {} });
  });
});

describe('paramsRefusal', () => {
  it('names the model of a change it cannot judge, and leaves removals and a missing change alone', () => {
    expect(paramsRefusal({ params: { nobody: { sampler: 'euler' } } }, manifestOf)).toMatchObject({
      code: 'INVALID_INPUT',
      details: { key: 'models.params', model: 'nobody' },
    });
    expect(paramsRefusal({ params: { nobody: null } }, manifestOf)).toBeUndefined();
    expect(paramsRefusal(undefined, manifestOf)).toBeUndefined();
  });
});
