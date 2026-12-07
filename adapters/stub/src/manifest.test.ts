import { ManifestSchema, modeInputs } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import manifestJson from '../manifest.json' with { type: 'json' };

import { manifest } from './manifest.ts';

describe('manifest.json', () => {
  it('passes the contracts schema', () => {
    const result = ManifestSchema.safeParse(manifestJson);
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it('targets the stub engine with modes of its own', () => {
    expect(manifest.engine).toBe('stub');
    expect(Object.keys(manifest.modes)).toEqual([
      'pattern',
      'remix',
      'tint',
      'patch',
      'guided',
      'restyle',
    ]);
    expect(modeInputs(manifest.modes.guided ?? {}).images).toEqual({ control: { min: 1, max: 1 } });
    expect(modeInputs(manifest.modes.pattern ?? {})).toMatchObject({
      refs: { min: 0, max: 0 },
      init: false,
    });
    expect(modeInputs(manifest.modes.remix ?? {})).toMatchObject({
      refs: { min: 1, max: 3 },
      size: 'firstRef',
    });
    expect(modeInputs(manifest.modes.tint ?? {})).toMatchObject({ init: true, strength: 0.4 });
    expect(modeInputs(manifest.modes.patch ?? {})).toMatchObject({
      init: true,
      mask: true,
      size: 'init',
    });
  });

  it('offers no sampler and one aspect of its own', () => {
    expect(manifest.advanced?.sampler).toBeUndefined();
    expect(manifest.advanced?.scheduler).toBeUndefined();
    expect(manifest.aspects).toEqual(['21:9']);
  });

  it('has an extra profile, no sampler and a LoRA family of its own', () => {
    expect(Object.keys(manifest.profiles)).toEqual(['sketch', 'standard', 'detail', 'tiny']);
    expect(manifest.defaults.sampler).toBeUndefined();
    expect(manifest.features).toEqual({ negative: true, transparent: false, seed: true });
    expect(manifest.loras?.match).toMatchObject({ blocks: 4, inDim: { dim: 64 } });
  });
});
