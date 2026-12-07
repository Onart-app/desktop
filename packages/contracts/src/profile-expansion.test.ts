import { describe, expect, it } from 'vitest';

import {
  applyProfile,
  baseProfileOf,
  builtInProfileSteps,
  builtInProfileValues,
  profileDifferences,
} from './profile-expansion.ts';

import type { ModelInfo } from './model-info.ts';
import type { ProfileValues } from './library.ts';

const PROFILE = { label: 'x', cfg: 1, cfgWithNegative: 3 };

const INFO = {
  id: 'qwen',
  profiles: [
    { ...PROFILE, name: 'sketch', longSide: 768, steps: 15 },
    { ...PROFILE, name: 'standard', longSide: 1024, steps: 25, default: true },
  ],
  aspects: ['1:1', '4:5'],
  samplers: ['euler'],
  schedulers: ['simple'],
  limits: { minSide: 256, maxSide: 2048 },
  supports: { loras: false, negative: true, transparent: false },
} as unknown as ModelInfo;

const VALUES: ProfileValues = { steps: 30, cfg: 1, cfgWithNegative: 3 };

describe('applyProfile', () => {
  it('keeps only what the model offers and passes an own «Розмір» on', () => {
    const base = baseProfileOf({ longSide: 1536 }, INFO);
    expect(base?.name).toBe('standard');
    if (base === undefined) {
      return;
    }

    expect(
      applyProfile(
        {
          ...VALUES,
          longSide: 1536,
          sampler: 'dpmpp_2m',
          scheduler: 'simple',
          loras: [{ name: 'ink', strength: 0.7 }],
        },
        base,
        INFO,
        true,
      ),
    ).toEqual({ steps: 30, cfg: 3, sizeBase: 1536, scheduler: 'simple' });
  });

  it('never sets a ratio, a size or a lock, whatever a row stored before profiles stopped holding one', () => {
    const base = baseProfileOf(VALUES, INFO);
    if (base === undefined) {
      return;
    }
    for (const aspect of ['4:5', { width: 1100, height: 1100 }]) {
      const applied = applyProfile({ ...VALUES, aspect } as ProfileValues, base, INFO, false);
      expect(applied).toEqual({ steps: 30, cfg: 1 });
      for (const key of ['aspect', 'size', 'sizeLocked']) {
        expect(applied, key).not.toHaveProperty(key);
      }
    }
  });
});

describe('profileDifferences', () => {
  const base = { steps: 25, cfg: 1, cfgWithNegative: 3 };
  const OWN = { steps: 25, cfg: 1, sampler: 'euler', scheduler: 'simple' };

  it('leaves out what equals the base profile and the model’s first sampler and scheduler', () => {
    expect(profileDifferences(OWN, base, INFO, false)).toEqual({});
    expect(profileDifferences({ steps: 25, cfg: 1 }, base, INFO, false)).toEqual({});
    expect(
      profileDifferences({ ...OWN, sampler: null, scheduler: null }, base, INFO, false),
    ).toEqual({});
  });

  it('names every value that departs from it', () => {
    expect(
      profileDifferences(
        { steps: 30, cfg: 2, sampler: 'heun', scheduler: 'karras' },
        base,
        INFO,
        false,
      ),
    ).toEqual({ steps: 30, cfg: 2, sampler: 'heun', scheduler: 'karras' });
  });

  it('compares cfg with the profile’s value for the negative prompt’s state', () => {
    expect(profileDifferences({ ...OWN, cfg: 3 }, base, INFO, true)).toEqual({});
    expect(profileDifferences({ ...OWN, cfg: 3 }, base, INFO, false)).toEqual({ cfg: 3 });
    expect(profileDifferences({ ...OWN, cfg: 1 }, base, INFO, true)).toEqual({ cfg: 1 });
  });
});

describe('builtInProfileSteps', () => {
  it.each([
    [20, 1, 50, { sketch: 10, standard: 20, detail: 30 }],
    [25, 1, 60, { sketch: 12, standard: 25, detail: 38 }],
    [30, 1, 60, { sketch: 15, standard: 30, detail: 45 }],
    [1, 1, 60, { sketch: 1, standard: 1, detail: 2 }],
    [50, 1, 60, { sketch: 25, standard: 50, detail: 60 }],
    [8, 8, 8, { sketch: 8, standard: 8, detail: 8 }],
  ])('gives a Standard of %i in %i..%i its sketch and detail', (standard, min, max, steps) => {
    expect(builtInProfileSteps(standard, { min, max })).toEqual(steps);
  });

  it('leaves a saved profile’s steps alone: a profile applies its own values on any base', () => {
    const base = baseProfileOf({ longSide: 1024 }, INFO);
    if (base === undefined) {
      return;
    }
    expect(applyProfile({ ...VALUES, steps: 37 }, base, INFO, false).steps).toBe(37);
  });
});

describe('builtInProfileValues', () => {
  it('keeps the steps, both cfg values and the «Розмір» of the built-in profile, and nothing else', () => {
    expect(builtInProfileValues({ ...PROFILE, longSide: 1024, steps: 25 })).toEqual({
      steps: 25,
      cfg: 1,
      cfgWithNegative: 3,
      longSide: 1024,
    });
  });
});
