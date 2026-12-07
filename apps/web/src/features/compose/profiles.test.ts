import { SavedProfileSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { qwenInfo, stubInfo } from '../../testing/fake-models.ts';
import {
  defaultProfile,
  departedOf,
  isCustom,
  profileChoices,
  profileCfg,
  profileCopyValues,
  profileFieldValues,
  profileSettings,
  profileValuesOf,
} from './profiles.ts';

import type { PanelValues, ProfileChoice, ProfileField } from './profiles.ts';

/** A row as an older version stored it, with a ratio (`aspect`) its profile no longer holds: the read drops it. */
const saved = (over: Record<string, unknown> = {}) =>
  SavedProfileSchema.parse({
    id: 'prf_0000000001',
    model: 'qwen-image-2.1',
    name: 'Banner',
    values: { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048, aspect: '16:9', count: 2 },
    createdAt: '2026-10-17T10:00:00.000Z',
    ...over,
  });

const panel = (over: Partial<PanelValues> = {}): PanelValues => ({
  steps: 25,
  cfg: 1,
  negativeOn: false,
  sampler: 'euler',
  scheduler: 'simple',
  loras: [],
  ...over,
});

const choiceOf = (key: string, saves = [saved()]): ProfileChoice => {
  const found = profileChoices(qwenInfo(), saves).find((entry) => entry.key === key);
  if (found === undefined) {
    throw new Error(`no choice ${key}`);
  }
  return found;
};

describe('profileChoices', () => {
  it('lists the built-in profiles in order, then the saved ones of this model', () => {
    const other = saved({ id: 'prf_0000000002', model: 'stub', name: 'Foreign' });
    const choices = profileChoices(qwenInfo(), [saved(), other]);
    expect(choices.map((entry) => [entry.key, entry.label, entry.own])).toEqual([
      ['sketch', w().web.shared.lib.profileWords.sketch, false],
      ['standard', w().web.shared.lib.profileWords.standard, false],
      ['detail', w().web.shared.lib.profileWords.detail, false],
      ['prf_0000000001', 'Banner', true],
    ]);
  });

  it('bases a saved profile on the built-in one with its long side, else on the default', () => {
    expect(choiceOf('prf_0000000001').base.name).toBe('detail');
    const odd = saved({ values: { steps: 9, cfg: 1, cfgWithNegative: 2, longSide: 999 } });
    expect(choiceOf('prf_0000000001', [odd]).base.name).toBe('standard');
  });

  it('knows the default profile of a model', () => {
    expect(defaultProfile(qwenInfo()).name).toBe('standard');
    expect(defaultProfile(stubInfo()).name).toBe('standard');
  });
});

describe('departedOf', () => {
  it('names the knob that moved, reading the cfg of the negative prompt’s state', () => {
    const standard = choiceOf('standard');
    expect(departedOf(panel(), standard)).toEqual({ steps: false, cfg: false });
    expect(departedOf(panel({ steps: 30 }), standard)).toEqual({ steps: true, cfg: false });
    expect(departedOf(panel({ negativeOn: true, cfg: 2.5 }), standard).cfg).toBe(false);
    expect(departedOf(panel({ negativeOn: true, cfg: 1 }), standard).cfg).toBe(true);
  });
});

describe('isCustom', () => {
  it('is false on the profile as chosen, with the negative on or off', () => {
    const standard = choiceOf('standard');
    expect(isCustom(panel(), standard)).toBe(false);
    expect(isCustom(panel({ negativeOn: true, cfg: 2.5 }), standard)).toBe(false);
  });

  it('is true once steps or cfg differ', () => {
    const standard = choiceOf('standard');
    expect(isCustom(panel({ steps: 30 }), standard)).toBe(true);
    expect(isCustom(panel({ cfg: 2 }), standard)).toBe(true);
    expect(isCustom(panel({ negativeOn: true, cfg: 1 }), standard)).toBe(true);
  });

  it('leaves free what a built-in profile does not set', () => {
    expect(isCustom(panel({ sampler: 'heun' }), choiceOf('standard'))).toBe(false);
  });

  it('judges what a saved profile sets: LoRAs; the ratio and a stored count are not read', () => {
    const banner = choiceOf('prf_0000000001');
    // the stored row holds `count: 2`: it loads, and the panel's count is not a part of the judgement
    const same = panel({ steps: 30, cfg: 1 });
    expect(banner.values.count).toBe(2);
    expect(isCustom(same, banner)).toBe(false);

    const withLoras = choiceOf('prf_0000000001', [
      saved({ values: { ...saved().values, loras: [{ name: 'a', strength: 0.5 }] } }),
    ]);
    const loras = [{ name: 'a', strength: 0.5 }];
    expect(isCustom({ ...same, loras }, withLoras)).toBe(false);
    expect(isCustom({ ...same, loras: [{ name: 'a', strength: 0.6 }] }, withLoras)).toBe(true);
    expect(isCustom({ ...same, loras: [] }, withLoras)).toBe(true);
  });
});

describe('a profile holds no ratio and no size', () => {
  const size = { width: 1056, height: 832 };

  it('drops the ratio or exact size a row stored before, and applies none', () => {
    const legacy = saved({ values: { ...saved().values, aspect: { width: 1056, height: 832 } } });
    expect(legacy.values).not.toHaveProperty('aspect');
    const settings = profileSettings(choiceOf('prf_0000000001', [legacy]), qwenInfo(), false);
    for (const key of ['aspect', 'size', 'sizeLocked']) {
      expect(settings, key).not.toHaveProperty(key);
    }
  });

  it('is a change when the panel sets a size (a slider moved), and not when it has none', () => {
    const standard = choiceOf('standard');
    expect(isCustom(panel({ size: null }), standard)).toBe(false);
    expect(isCustom(panel({}), standard)).toBe(false);
    expect(isCustom(panel({ size }), standard)).toBe(true);
    // an own profile reads the same: a size equal to the one it once held is no longer its own
    const same = panel({ steps: 30, cfg: 1 });
    expect(isCustom({ ...same, size: null }, choiceOf('prf_0000000001'))).toBe(false);
    expect(isCustom({ ...same, size }, choiceOf('prf_0000000001'))).toBe(true);
  });

  it('leaves the size out of the comparison when the panel has no size row (undefined)', () => {
    expect(isCustom(panel({ size: undefined }), choiceOf('standard'))).toBe(false);
  });

  it('saves no ratio or size, from a panel with a size or without', () => {
    for (const over of [{ size }, { size: null }]) {
      expect(profileValuesOf(panel(over), choiceOf('standard'))).not.toHaveProperty('aspect');
    }
  });
});

describe('profileCfg', () => {
  it('picks the cfg for the negative prompt state', () => {
    expect(profileCfg(choiceOf('standard'), false)).toBe(1);
    expect(profileCfg(choiceOf('standard'), true)).toBe(2.5);
  });
});

describe('profileSettings', () => {
  it('sets only steps and cfg for a built-in profile', () => {
    expect(profileSettings(choiceOf('detail'), qwenInfo(), true)).toEqual({
      profileKey: 'detail',
      steps: 36,
      cfg: 2.5,
    });
  });

  it('adds what a saved profile carries and the model can take', () => {
    const rich = saved({
      values: {
        steps: 30,
        cfg: 1,
        cfgWithNegative: 3,
        longSide: 2048,
        aspect: '16:9',
        count: 2,
        sampler: 'heun',
        scheduler: 'nope',
        loras: [{ name: 'a', strength: 0.5 }],
      },
    });
    // the stored `count: 2` is not applied: choosing a profile never changes the panel's count
    expect(profileSettings(choiceOf('prf_0000000001', [rich]), qwenInfo(), false)).toEqual({
      profileKey: 'prf_0000000001',
      steps: 30,
      cfg: 1,
      sampler: 'heun',
      loras: [{ name: 'a', strength: 0.5 }],
    });
  });

  it('drops values the model does not offer', () => {
    const rich = saved({
      values: {
        steps: 30,
        cfg: 1,
        cfgWithNegative: 3,
        aspect: '16:9',
        sampler: 'heun',
      },
    });
    const choices = profileChoices(stubInfo(), [{ ...rich, model: 'stub' }]);
    const own = choices.find((entry) => entry.own);
    expect(own).toBeDefined();
    if (own !== undefined) {
      expect(profileSettings(own, stubInfo(), false)).toEqual({
        profileKey: 'prf_0000000001',
        steps: 30,
        cfg: 1,
      });
    }
  });
});

describe('profileValuesOf', () => {
  it('keeps the panel on top of the base: the negative cfg goes to cfgWithNegative', () => {
    const standard = choiceOf('standard');
    expect(profileValuesOf(panel({ steps: 30 }), standard)).not.toHaveProperty('count');
    expect(profileValuesOf(panel({ steps: 30 }), standard)).toMatchObject({
      steps: 30,
      cfg: 1,
      cfgWithNegative: 2.5,
      longSide: 1024,
      sampler: 'euler',
      scheduler: 'simple',
      loras: [],
    });
    expect(profileValuesOf(panel({ negativeOn: true, cfg: 3.5 }), standard)).toMatchObject({
      cfg: 1,
      cfgWithNegative: 3.5,
    });
  });

  it('leaves out a sampler the model does not choose', () => {
    const values = profileValuesOf(panel({ sampler: null, scheduler: null }), choiceOf('standard'));
    expect(values).not.toHaveProperty('sampler');
    expect(values).not.toHaveProperty('scheduler');
  });
});

describe("a profile and the model's own knobs", () => {
  const knobbed = () => ({
    ...qwenInfo(),
    knobs: [
      {
        name: 'shift',
        kind: 'number' as const,
        default: 3,
        recommended: 3,
        min: 0,
        max: 100,
        step: 0.01,
        track: [0, 10] as [number, number],
      },
    ],
  });

  it('saves the knobs the panel moved, applies those the model has at values it takes, and is «Свій» once they differ', () => {
    const standard = choiceOf('standard');
    const values = profileValuesOf(panel({ params: { shift: 5 } }), standard);
    expect(values.params).toEqual({ shift: 5 });
    expect(profileValuesOf(panel(), standard)).not.toHaveProperty('params');

    const own = profileChoices(knobbed(), [saved({ values: { ...values } })]).find(
      (one) => one.own,
    );
    expect(own).toBeDefined();
    if (own !== undefined) {
      expect(profileSettings(own, knobbed(), false)).toMatchObject({ params: { shift: 5 } });
      // the other model has no such knob: it applies none
      expect(profileSettings(own, qwenInfo(), false)).not.toHaveProperty('params');
      expect(isCustom(panel({ params: { shift: 5 } }), own)).toBe(false);
      expect(isCustom(panel({ params: { shift: 6 } }), own)).toBe(true);
      expect(isCustom(panel(), own)).toBe(true);
      expect(profileFieldValues(own, knobbed(), false, 'params')).toEqual({ params: { shift: 5 } });
    }
  });

  it('leaves out a knob the model no longer takes: the choice says so, and the panel does not read as «Свій»', () => {
    const standard = choiceOf('standard');
    const values = profileValuesOf(panel(), standard);
    const stale = { ...values, params: { gone: 1 } };
    const own = profileChoices(knobbed(), [saved({ values: stale })]).find((one) => one.own);
    expect(own?.bent).toBe(true);
    expect(own?.values).not.toHaveProperty('params');
    const fresh = profileChoices(knobbed(), [saved({ values })]).find((one) => one.own);
    expect(fresh?.bent).toBeUndefined();
  });
});

describe('profileCopyValues', () => {
  it('copies a built-in profile’s numbers and «Розмір», and an own profile’s stored values', () => {
    expect(profileCopyValues(choiceOf('detail'))).toEqual({
      steps: 36,
      cfg: 1,
      cfgWithNegative: 2.5,
      longSide: 2048,
    });
    expect(profileCopyValues(choiceOf('prf_0000000001'))).toEqual({
      steps: 30,
      cfg: 1,
      cfgWithNegative: 3,
      longSide: 2048,
      count: 2,
    });
  });
});

describe('«Розмір» of a profile', () => {
  const same = { steps: 30, cfg: 1 };

  it('counts a «Розмір» other than the profile own as a change; null is the own', () => {
    const standard = choiceOf('standard');
    expect(isCustom(panel({ base: null }), standard)).toBe(false);
    expect(isCustom(panel({ base: 512 }), standard)).toBe(true);
    // undefined: the panel has no size row
    expect(isCustom(panel({ base: undefined }), standard)).toBe(false);
    // a base equal to the own never stands (the draft settles it to null), but it compares equal too
    expect(isCustom(panel({ base: 1024 }), standard)).toBe(false);
  });

  it('compares a saved profile with the «Розмір» it stored as its longSide', () => {
    const small = choiceOf('prf_0000000001', [
      saved({ values: { ...saved().values, longSide: 512 } }),
    ]);
    // no built-in profile has 512: the default one is the base, but 512 is the profile's own «Розмір»
    expect(small.base.name).toBe('standard');
    expect(profileSettings(small, qwenInfo(), false)).toMatchObject({ sizeBase: 512 });
    expect(isCustom(panel({ ...same, base: 512 }), small)).toBe(false);
    expect(isCustom(panel({ ...same, base: null }), small)).toBe(true);
  });

  it('sets no «Розмір» for a profile whose longSide a built-in profile has', () => {
    expect(profileSettings(choiceOf('prf_0000000001'), qwenInfo(), false)).not.toHaveProperty(
      'sizeBase',
    );
    expect(profileSettings(choiceOf('detail'), qwenInfo(), false)).not.toHaveProperty('sizeBase');
  });

  it('saves the chosen «Розмір» as the longSide, else the base profile own', () => {
    expect(profileValuesOf(panel({ base: 512 }), choiceOf('standard')).longSide).toBe(512);
    expect(profileValuesOf(panel({ base: null }), choiceOf('detail')).longSide).toBe(2048);
    expect(profileValuesOf(panel({}), choiceOf('standard')).longSide).toBe(1024);
  });
});

describe('profileFieldValues', () => {
  const rich = choiceOf('prf_0000000001', [
    saved({
      values: {
        steps: 31,
        cfg: 1,
        cfgWithNegative: 3,
        longSide: 512,
        count: 4,
        sampler: 'heun',
        loras: [{ name: 'a.safetensors', strength: 0.5 }],
      },
    }),
  ]);
  const fieldOf = (choice: ProfileChoice, field: ProfileField) =>
    profileFieldValues(choice, qwenInfo(), false, field);

  it('keeps one field of what the profile sets and nothing of the rest', () => {
    expect(fieldOf(rich, 'steps')).toEqual({ steps: 31 });
    expect(fieldOf(rich, 'cfg')).toEqual({ cfg: 1 });
    expect(fieldOf(rich, 'size')).toEqual({ sizeBase: 512 });
    expect(fieldOf(rich, 'sampler')).toEqual({ sampler: 'heun' });
    expect(fieldOf(rich, 'loras')).toEqual({
      loras: [{ name: 'a.safetensors', strength: 0.5 }],
    });
  });

  it('gives the profile’s own «Розмір» back as no base, and sets nothing the profile does not hold', () => {
    const detail = choiceOf('detail');
    expect(fieldOf(detail, 'size')).toEqual({ sizeBase: null });
    expect(fieldOf(detail, 'scheduler')).toEqual({});
    expect(fieldOf(detail, 'loras')).toEqual({ loras: [] });
  });
});
