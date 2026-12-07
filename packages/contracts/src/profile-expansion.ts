import { knobsRefused, knobsTaken, sameKnobValue } from './knob.ts';

import type { KnobValues, ManifestKnobs } from './knob.ts';
import type { ModelInfo, ModelProfileInfo } from './model-info.ts';
import type { ProfileValues } from './library.ts';

/**
 * What a profile's values come to on one model: the settings that apply (`steps` and `cfg` always, each further value
 * only when the model can take it). The panel turns it into draft fields and `onart run` into options, so a saved profile
 * means the same in both.
 */
export interface AppliedProfile {
  steps: number;
  /** The cfg for the negative prompt's state. */
  cfg: number;
  /** «Розмір» (the side of the square with the frame's area) of a profile whose `longSide` no built-in profile has; absent: the base profile's own. */
  sizeBase?: number;
  /** Only a sampler the model lists. */
  sampler?: string;
  /** Only a scheduler the model lists. */
  scheduler?: string;
  loras?: { name: string; strength: number }[];
  /** Only the model's own knobs it has, at values they take. */
  params?: KnobValues;
}

/** A model's knobs as the manifest keys them, from the list `models.list` gives. */
const knobsOfInfo = (info: Pick<ModelInfo, 'knobs'>): ManifestKnobs | undefined =>
  info.knobs === undefined
    ? undefined
    : Object.fromEntries(info.knobs.map((knob) => [knob.name, knob]));

/**
 * The part of `values` the model's knobs take: a name it has no knob for, or a value its knob refuses, is left out (a profile or a
 * frame made for another model or graph). `undefined` when none is left.
 */
export const knobsTakenBy = (
  info: Pick<ModelInfo, 'knobs'>,
  values: Readonly<KnobValues> | undefined,
): KnobValues | undefined => knobsTaken(knobsOfInfo(info), values);

/** The names in `values` the model's knobs do not take: what a stale profile or frame loses, to be said in a warning. */
export const knobsRefusedBy = (
  info: Pick<ModelInfo, 'knobs'>,
  values: Readonly<KnobValues> | undefined,
): string[] => knobsRefused(knobsOfInfo(info), values);

/**
 * The part of `values` that departs from the knobs' effective defaults (the user's `models.params` over the graph's), the knobs the
 * request sends as `advanced.params`; `undefined` when none departs.
 */
export const knobChanges = (
  info: Pick<ModelInfo, 'knobs'>,
  values: Readonly<KnobValues> | undefined,
): KnobValues | undefined => {
  const taken = knobsTakenBy(info, values);
  const kept = Object.entries(taken ?? {}).filter(([name, value]) => {
    const knob = info.knobs?.find((one) => one.name === name);
    return knob === undefined || !sameKnobValue(knob, value, knob.default);
  });
  return kept.length === 0 ? undefined : Object.fromEntries(kept);
};

/** The built-in profile a saved profile is based on: the one with its `longSide`, else the model's default, else the first. */
export const baseProfileOf = (
  values: Pick<ProfileValues, 'longSide'>,
  info: Pick<ModelInfo, 'profiles'>,
): ModelProfileInfo | undefined =>
  info.profiles.find((profile) => profile.longSide === values.longSide) ??
  info.profiles.find((profile) => profile.default === true) ??
  info.profiles.at(0);

/** The further values of a profile that the model can take: a sampler or scheduler it lists, LoRAs, knobs it has. */
function offeredValues(
  values: ProfileValues,
  info: ModelInfo,
): Pick<AppliedProfile, 'sampler' | 'scheduler' | 'loras' | 'params'> {
  const params = knobsTakenBy(info, values.params);
  return {
    ...(params === undefined ? {} : { params }),
    ...(values.sampler !== undefined && info.samplers.includes(values.sampler)
      ? { sampler: values.sampler }
      : {}),
    ...(values.scheduler !== undefined && info.schedulers.includes(values.scheduler)
      ? { scheduler: values.scheduler }
      : {}),
    ...(values.loras !== undefined && info.supports.loras
      ? { loras: values.loras.map(({ name, strength }) => ({ name, strength })) }
      : {}),
  };
}

/**
 * What a profile's `values` set on `info` when `base` is the built-in profile its request names: steps and cfg (for the
 * negative's state) always, and each further value only when the model can take it — a sampler or scheduler it lists, LoRAs where
 * it takes them. It never sets a ratio or a size: a profile's base is its area. A «Розмір»
 * (`longSide`) that is not the base profile's own comes as `sizeBase`. Pure; the single owner of what a profile means.
 */
export function applyProfile(
  values: ProfileValues,
  base: ModelProfileInfo,
  info: ModelInfo,
  negativeOn: boolean,
): AppliedProfile {
  const longSide = values.longSide ?? base.longSide;
  return {
    steps: values.steps,
    cfg: negativeOn ? values.cfgWithNegative : values.cfg,
    ...(longSide === base.longSide ? {} : { sizeBase: longSide }),
    ...offeredValues(values, info),
  };
}

/**
 * The sampler or scheduler the model itself runs with: the first it lists (`null` when it offers none). The request leaves
 * it out, a model switch starts on it, and «Детальніше» marks it and returns to it.
 */
export function ownChoice(
  info: Pick<ModelInfo, 'samplers' | 'schedulers'>,
  kind: 'sampler' | 'scheduler',
): string | null {
  return (kind === 'sampler' ? info.samplers : info.schedulers)[0] ?? null;
}

/** The values of a request that depart from its base profile: each key is present only when it differs. */
export interface ProfileDifferences {
  steps?: number;
  cfg?: number;
  sampler?: string;
  scheduler?: string;
  params?: KnobValues;
}

/**
 * Only what `current` sets differently from the built-in profile `base`: steps, the cfg for the negative prompt's state,
 * a sampler or scheduler other than the model's first, the knobs off their defaults; the studio's own defaults cover the rest. A sampler or scheduler that is
 * `null` or `undefined` is not set and never differs. The one rule behind the panel's request (`advanced`) and `onart run
 * --profile <saved>`, so the two send the same.
 */
export function profileDifferences(
  current: {
    steps: number;
    cfg: number;
    sampler?: string | null | undefined;
    scheduler?: string | null | undefined;
    params?: Readonly<KnobValues> | undefined;
  },
  base: Pick<ModelProfileInfo, 'steps' | 'cfg' | 'cfgWithNegative'>,
  info: Pick<ModelInfo, 'samplers' | 'schedulers' | 'knobs'>,
  negativeOn: boolean,
): ProfileDifferences {
  const { sampler, scheduler } = current;
  const params = knobChanges(info, current.params);
  return {
    ...(params === undefined ? {} : { params }),
    ...(current.steps === base.steps ? {} : { steps: current.steps }),
    ...(current.cfg === (negativeOn ? base.cfgWithNegative : base.cfg) ? {} : { cfg: current.cfg }),
    ...(sampler === null || sampler === undefined || sampler === ownChoice(info, 'sampler')
      ? {}
      : { sampler }),
    ...(scheduler === null || scheduler === undefined || scheduler === ownChoice(info, 'scheduler')
      ? {}
      : { scheduler }),
  };
}

/** `value` rounded to a whole number, a half going to the even one (12.5 → 12, 37.5 → 38), so the halves of a step count fall evenly both ways. */
const roundHalfToEven = (value: number): number => {
  const below = Math.floor(value);
  if (value - below !== 0.5) {
    return Math.round(value);
  }
  return below % 2 === 0 ? below : below + 1;
};

/**
 * The steps of a model's three built-in profiles, from its «Стандарт» steps and the steps range it works in: «Ескіз» is half of
 * «Стандарт» (not below the range's minimum), «Деталь» one and a half (not above its maximum). A distilled model's range is its makers'
 * count alone, so all three come to that count. Pure; the one owner of the rule, read by the catalog's build and the catalog's test.
 */
export function builtInProfileSteps(
  standard: number,
  range: { min: number; max: number },
): Record<'sketch' | 'standard' | 'detail', number> {
  return {
    sketch: Math.max(range.min, roundHalfToEven(standard / 2)),
    standard,
    detail: Math.min(range.max, roundHalfToEven(standard * 1.5)),
  };
}

/**
 * The values a copy of the built-in profile `profile` keeps: its steps, both cfg values and its «Розмір» (`longSide`). The one rule of
 * the SPA's «Дублювати» and `onart profile copy`; an own profile's copy keeps its stored values instead.
 */
export const builtInProfileValues = (
  profile: Pick<ModelProfileInfo, 'steps' | 'cfg' | 'cfgWithNegative' | 'longSide'>,
): ProfileValues => ({
  steps: profile.steps,
  cfg: profile.cfg,
  cfgWithNegative: profile.cfgWithNegative,
  longSide: profile.longSide,
});
