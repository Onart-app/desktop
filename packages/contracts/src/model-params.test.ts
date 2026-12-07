import { describe, expect, it } from 'vitest';

import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { ManifestSchema, MAX_CFG, MAX_STEPS } from './manifest.ts';
import { applyModelParams, modelParamIssues, recommendedParams } from './model-params.ts';

/** The Qwen manifest as the adapter ships it: its `advanced` also lists euler and simple, the only GPU-proven pair. */
const qwen = ManifestSchema.parse({
  ...(qwenImage21Manifest as Record<string, unknown>),
  advanced: {
    steps: [1, 60],
    cfg: [1, 6, 0.5],
    sampler: ['euler', 'dpmpp_2m'],
    scheduler: ['simple'],
  },
});

describe('modelParamIssues on the Qwen manifest (steps 1..60, cfg 1..6, 256..2048 on a 32 grid)', () => {
  it('finds nothing wrong with a value inside its ranges, on the grid and on the lists', () => {
    expect(
      modelParamIssues(qwen, {
        cfg: 2.5,
        sampler: 'euler',
        scheduler: 'simple',
        profiles: { sketch: { steps: 12, longSide: 640 }, detail: { longSide: 2048 } },
      }),
    ).toEqual([]);
    expect(modelParamIssues(qwen, {})).toEqual([]);
  });

  it.each([
    ['cfg below zero', { cfg: -1 }, 'cfg', 'range'],
    ['cfg above the engine bound', { cfg: MAX_CFG + 1 }, 'cfg', 'range'],
    ['a sampler the model does not offer', { sampler: 'ddim' }, 'sampler', 'not-offered'],
    ['a scheduler the model does not offer', { scheduler: 'karras' }, 'scheduler', 'not-offered'],
    [
      'steps above the engine bound',
      { profiles: { standard: { steps: MAX_STEPS + 1 } } },
      'profiles.standard.steps',
      'range',
    ],
    [
      'a long side under the minimum',
      { profiles: { standard: { longSide: 128 } } },
      'profiles.standard.longSide',
      'range',
    ],
    [
      'a long side over the maximum',
      { profiles: { standard: { longSide: 4096 } } },
      'profiles.standard.longSide',
      'range',
    ],
    [
      'a profile the model lacks',
      { profiles: { turbo: { steps: 4 } } },
      'profiles.turbo',
      'unknown-profile',
    ],
  ])('refuses %s', (_name, params, field, reason) => {
    const issues = modelParamIssues(qwen, params);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ field, reason });
  });

  it('takes a cfg or a step count past the declared top, as a request does, and holds a fixed one to its value', () => {
    expect(modelParamIssues(qwen, { cfg: 7, profiles: { standard: { steps: 99 } } })).toEqual([]);
    const fixed = ManifestSchema.parse({
      ...qwen,
      advanced: { ...qwen.advanced, cfg: [1, 1, 0.1] },
    });
    expect(modelParamIssues(fixed, { cfg: 1 })).toEqual([]);
    expect(modelParamIssues(fixed, { cfg: 2 })).toHaveLength(1);
  });

  it('takes a long side of any whole value inside the range, off the engine grid too', () => {
    expect(modelParamIssues(qwen, { profiles: { standard: { longSide: 1000 } } })).toEqual([]);
  });

  it('takes a long side up to the largest area side, not the longest side, where the model has a pixel count', () => {
    const area = ManifestSchema.parse({
      ...qwen,
      limits: { minSide: 256, maxSide: 2752, multipleOf: 16, maxPixels: 4_300_800 },
    });
    const side = (longSide: number) =>
      modelParamIssues(area, { profiles: { detail: { longSide } } });
    expect(side(2073)).toEqual([]);
    expect(side(2074).map((issue) => issue.field)).toEqual(['profiles.detail.longSide']);
  });

  it('reports every refused value, not only the first', () => {
    const issues = modelParamIssues(qwen, { cfg: MAX_CFG + 1, sampler: 'ddim' });
    expect(issues.map((issue) => issue.field)).toEqual(['cfg', 'sampler']);
  });

  it('offers only its default when the manifest lists no sampler, and checks no range without one', () => {
    const bareJson = structuredClone(qwenImage21Manifest) as Record<string, unknown>;
    delete bareJson.advanced;
    const bare = ManifestSchema.parse(bareJson);
    expect(modelParamIssues(bare, { sampler: 'euler', scheduler: 'simple' })).toEqual([]);
    expect(modelParamIssues(bare, { sampler: 'dpmpp_2m' })[0]).toMatchObject({
      reason: 'not-offered',
    });
    expect(modelParamIssues(bare, { cfg: 50 })).toEqual([]);
  });

  it('judges the steps of a model that declares none by the span of its profiles: past the engine bound, or off a fixed value, is refused', () => {
    const bareJson = structuredClone(qwenImage21Manifest) as Record<string, unknown>;
    delete bareJson.advanced;
    const bare = ManifestSchema.parse(bareJson);
    const steps = (value: number) => ({ profiles: { standard: { steps: value } } });
    expect(modelParamIssues(bare, steps(500))).toEqual([]);
    expect(modelParamIssues(bare, steps(MAX_STEPS + 1))[0]).toMatchObject({
      field: 'profiles.standard.steps',
      reason: 'range',
    });

    const fixed = ManifestSchema.parse({
      ...bareJson,
      profiles: Object.fromEntries(
        Object.entries(bare.profiles).map(([name, profile]) => [name, { ...profile, steps: 4 }]),
      ),
    });
    expect(modelParamIssues(fixed, steps(4))).toEqual([]);
    expect(modelParamIssues(fixed, steps(8))[0]).toMatchObject({ reason: 'range' });
  });
});

describe('applyModelParams', () => {
  it('is the manifest itself with no params, an empty set or only a stale profile', () => {
    expect(applyModelParams(qwen, undefined)).toBe(qwen);
    expect(applyModelParams(qwen, {})).toBe(qwen);
    expect(applyModelParams(qwen, { profiles: { turbo: { steps: 4 } } })).toBe(qwen);
  });

  it('lays cfg, sampler, scheduler and a profile steps and long side over the defaults', () => {
    const applied = applyModelParams(qwen, {
      cfg: 2,
      sampler: 'euler',
      scheduler: 'simple',
      profiles: { standard: { steps: 40, longSide: 1280 }, sketch: { steps: 8 } },
    });
    expect(applied.defaults).toMatchObject({ cfg: 2, cfgWithNegative: 2.5, steps: 25 });
    expect(applied.profiles.standard).toMatchObject({ steps: 40, longSide: 1280 });
    expect(applied.profiles.sketch).toMatchObject({ steps: 8, longSide: 768 });
    expect(applied.profiles.detail).toEqual(qwen.profiles.detail);
  });

  it('changes nothing but those keys and leaves the input manifest untouched', () => {
    const before = structuredClone(qwen);
    const applied = applyModelParams(qwen, { cfg: 3, profiles: { detail: { steps: 50 } } });
    expect({ ...applied, defaults: null, profiles: null }).toEqual({
      ...qwen,
      defaults: null,
      profiles: null,
    });
    expect(qwen).toEqual(before);
  });
});

describe('recommendedParams', () => {
  it('lists the manifest values, every profile with steps (its own, else the default) and long side', () => {
    expect(recommendedParams(qwen)).toEqual({
      cfg: 1,
      sampler: 'euler',
      scheduler: 'simple',
      profiles: {
        sketch: { steps: 20, longSide: 768 },
        standard: { steps: 25, longSide: 1024 },
        detail: { steps: 36, longSide: 2048 },
      },
    });
  });

  it('falls back to defaults.steps for a profile without its own, and leaves out a sampler the manifest names not', () => {
    const recommended = recommendedParams({
      defaults: { steps: 25, cfg: 1 },
      profiles: { ...qwen.profiles, standard: { longSide: 1024 } },
    });
    expect(recommended.profiles?.standard).toEqual({ steps: 25, longSide: 1024 });
    expect(recommended).not.toHaveProperty('sampler');
  });

  it('applied back over the manifest, changes nothing', () => {
    expect(applyModelParams(qwen, recommendedParams(qwen)).profiles).toEqual(qwen.profiles);
  });
});
