import { ModelInfoSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { qwenInfo, withoutLimits } from '../../testing/fake-models.ts';
import { paramPatch, paramRows, paramWord, profileRanges } from './params-view.ts';

import type { MenuEntry, MenuItem } from '../../shared/ui/index.ts';
import type { ModelParams } from '@onart/contracts';

const rowsOf = (entries: readonly MenuEntry[]): MenuItem[] =>
  entries.filter((entry): entry is MenuItem => typeof entry === 'object' && 'value' in entry);

const RECOMMENDED: ModelParams = {
  cfg: 1,
  sampler: 'euler',
  scheduler: 'simple',
  profiles: {
    sketch: { steps: 20, longSide: 768 },
    standard: { steps: 25, longSide: 1024 },
    detail: { steps: 36, longSide: 2048 },
  },
};

describe('paramRows', () => {
  it('takes the ranges from the model’s entry and the notches from the recommended values', () => {
    const rows = paramRows(qwenInfo(), { recommended: RECOMMENDED, effective: RECOMMENDED });
    expect(rows.cfg).toMatchObject({
      key: 'cfg',
      label: 'CFG',
      min: 0,
      max: 6,
      step: 0.1,
      recommended: 1,
      value: 1,
    });
    expect(
      rows.choices.map((one) => [
        one.key,
        one.label,
        one.value,
        rowsOf(one.entries).map((e) => e.value),
      ]),
    ).toEqual([
      [
        'sampler',
        w().web.entities.diffusion.params.sampler,
        'euler',
        ['euler', 'euler_ancestral', 'heun'],
      ],
      [
        'scheduler',
        w().web.entities.diffusion.params.scheduler,
        'simple',
        ['simple', 'normal', 'karras'],
      ],
    ]);
    const { profileWords } = w().web.shared.lib;
    expect(rows.profiles.map((one) => [one.name, one.label])).toEqual([
      ['sketch', profileWords.sketch],
      ['standard', profileWords.standard],
      ['detail', profileWords.detail],
    ]);
    expect(rows.profiles[1]?.steps).toMatchObject({
      key: 'steps:standard',
      min: 1,
      max: 60,
      step: 1,
      recommended: 25,
      value: 25,
    });
    expect(rows.profiles[1]?.longSide).toMatchObject({
      key: 'longSide:standard',
      min: 256,
      max: 2048,
      step: 1,
      recommended: 1024,
      value: 1024,
    });
  });

  it('reads a departure as the value in force and keeps the notch on the recommendation', () => {
    const effective: ModelParams = {
      cfg: 3,
      sampler: 'heun',
      profiles: { standard: { steps: 30 } },
    };
    const rows = paramRows(qwenInfo(), { recommended: RECOMMENDED, effective });
    expect(rows.cfg).toMatchObject({ recommended: 1, value: 3 });
    expect(rows.choices[0]).toMatchObject({ recommended: 'euler', value: 'heun' });
    expect(rows.choices[1]).toMatchObject({ value: 'simple' });
    expect(rows.profiles[1]?.steps).toMatchObject({ recommended: 25, value: 30 });
    expect(rows.profiles[1]?.longSide).toMatchObject({ value: 1024 });
    expect(rows.profiles[0]?.steps).toMatchObject({ value: 20 });
  });

  it('offers no sampler or scheduler cell where the model offers no choice, and no side slider without limits', () => {
    const info = ModelInfoSchema.parse({
      ...qwenInfo(),
      samplers: [],
      schedulers: ['simple'],
      limits: undefined,
    });
    const rows = paramRows(info, { recommended: RECOMMENDED, effective: {} });
    expect(rows.choices).toEqual([]);
    expect(rows.profiles.every((one) => one.longSide === null)).toBe(true);
    // with nothing stored the profile's own numbers are the values
    expect(rows.profiles[0]?.steps.value).toBe(20);
  });
});

describe('paramPatch', () => {
  it('writes one key as the settings patch of one model', () => {
    expect(paramPatch('cfg', 3.5)).toEqual({ cfg: 3.5 });
    expect(paramPatch('sampler', 'heun')).toEqual({ sampler: 'heun' });
    expect(paramPatch('scheduler', 'karras')).toEqual({ scheduler: 'karras' });
    expect(paramPatch('steps:detail', 40)).toEqual({ profiles: { detail: { steps: 40 } } });
    expect(paramPatch('longSide:sketch', 832)).toEqual({ profiles: { sketch: { longSide: 832 } } });
  });

  it('writes nothing for a key and value that do not go together', () => {
    expect(paramPatch('cfg', 'x')).toEqual({});
    expect(paramPatch('steps:detail', 'x')).toEqual({});
  });

  it('reads numbers with a decimal comma', () => {
    expect(paramWord(3.5)).toBe('3,5');
    expect(paramWord(25)).toBe('25');
  });
});

describe('profileRanges', () => {
  it('gives «Кроки» the model’s steps and «Розмір» the limits in whole pixels, the same tracks the model page draws', () => {
    const info = qwenInfo();
    const ranges = profileRanges(info);
    expect(ranges.steps).toEqual({ min: info.steps.min, max: info.steps.max, step: 1 });
    expect(ranges.side).toEqual({ min: 256, max: 2048, step: 1 });
    const rows = paramRows(info, { recommended: RECOMMENDED, effective: RECOMMENDED });
    expect(rows.profiles[0]?.steps).toMatchObject(ranges.steps);
    expect(rows.profiles[0]?.longSide).toMatchObject(ranges.side ?? {});
  });

  it('ends «Розмір» at the largest area side of a model with a pixel count of its own, not at its longest side', () => {
    const info = { ...qwenInfo(), limits: { minSide: 256, maxSide: 2752, maxPixels: 4_300_800 } };
    expect(profileRanges(info).side).toEqual({ min: 256, max: 2073, step: 1 });
  });

  it('has no «Розмір» for a model that declares no size limits', () => {
    expect(profileRanges(withoutLimits(qwenInfo())).side).toBeNull();
  });
});
