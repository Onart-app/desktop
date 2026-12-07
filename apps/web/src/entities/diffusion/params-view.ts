import { largestAreaSide, MAX_CFG, MAX_STEPS } from '@onart/contracts';

import { f, w } from '../../shared/i18n/index.ts';
import { profileWord } from '../../shared/lib/index.ts';
import { samplingEntries } from './sampling-menu.ts';

import type { MenuEntry } from '../../shared/ui/index.ts';
import type { ModelInfo, ModelParams, ModelParamsPatch } from '@onart/contracts';

// The «Параметри» tab of a catalog model's card: the model's own values over the manifest's recommended ones. The ranges
// come from `models.list` (the effective manifest); the recommended and the effective values from `models.detail`.

/** The name of one value the tab edits: the shared `cfg`, `sampler` and `scheduler`, and per profile its `steps` and `longSide`. */
export type ParamKey = 'cfg' | 'sampler' | 'scheduler' | `steps:${string}` | `longSide:${string}`;

/** One slider of the tab: its key, label, range and the recommended / current values. */
export interface ParamSlider {
  key: ParamKey;
  label: string;
  min: number;
  max: number;
  step: number;
  /** The most a typed value may reach above `max` (the engine's bound: «CFG» and «Кроки»); the track then reads full. */
  limit?: number;
  /** The manifest's value: the slider's notch and what a reset returns to. */
  recommended: number;
  /** The value in force (the recommendation or the user's departure from it). */
  value: number;
}

/** A choice among the model's samplers or schedulers; `entries` are the menu's rows. */
export interface ParamChoice {
  key: 'sampler' | 'scheduler';
  label: string;
  entries: MenuEntry[];
  recommended: string;
  value: string;
}

/** One built-in profile's pair of sliders; `longSide` is absent for a model that declares no size limits. */
export interface ProfileRows {
  name: string;
  label: string;
  steps: ParamSlider;
  longSide: ParamSlider | null;
}

/** The whole tab. */
export interface ParamRows {
  cfg: ParamSlider;
  /** Present only when the model offers more than one. */
  choices: ParamChoice[];
  profiles: ProfileRows[];
}

/** The words of the tab's rows. */
const paramLabels = () =>
  ({
    cfg: 'CFG',
    sampler: w().web.entities.diffusion.params.sampler,
    scheduler: w().web.entities.diffusion.params.scheduler,
    steps: w().web.entities.diffusion.params.steps,
    longSide: w().web.entities.llm.shared.size,
  }) as const;

/** What the tab needs to know about the model's ranges: `models.list`'s entry. */
export type ParamsInfo = Pick<
  ModelInfo,
  'steps' | 'cfg' | 'samplers' | 'schedulers' | 'suited' | 'limits' | 'profiles'
>;

/** What the tab reads of the detail: the recommended and the effective values. */
export interface ParamsValues {
  recommended: ModelParams;
  effective: ModelParams;
}

/** A value in `values`' order of trust: the effective one, else the recommended one, else the profile's own number. */
const pick = (...values: readonly (number | undefined)[]): number =>
  values.find((value) => value !== undefined) ?? 0;

const choiceOf = (
  key: 'sampler' | 'scheduler',
  info: ParamsInfo,
  values: ParamsValues,
): ParamChoice | null => {
  const offered = key === 'sampler' ? info.samplers : info.schedulers;
  const recommended = values.recommended[key] ?? offered[0] ?? '';
  return offered.length < 2
    ? null
    : {
        key,
        label: paramLabels()[key],
        // the recommended one wears the crown (the slider's notch) and is what a reset returns to
        entries: samplingEntries(info, key, undefined, recommended),
        recommended,
        value: values.effective[key] ?? recommended,
      };
};

/** The track of one slider: its ends and its step. */
interface TrackRange {
  min: number;
  max: number;
  step: number;
}

/** The ranges of the two values a profile holds: its «Кроки» and its «Розмір» (null for a model that declares no size limits). */
interface ProfileRanges {
  steps: TrackRange;
  side: TrackRange | null;
}

/**
 * The ranges of a profile’s «Кроки» and «Розмір» on `info`: the one place they are worked out, for the model page’s per-profile
 * sliders and for an own profile’s page in the parameters panel.
 */
export const profileRanges = (info: Pick<ParamsInfo, 'steps' | 'limits'>): ProfileRanges => ({
  steps: { min: info.steps.min, max: info.steps.max, step: 1 },
  side:
    info.limits === undefined
      ? null
      : { min: info.limits.minSide, max: largestAreaSide(info.limits), step: 1 },
});

/** The range as it stands when it has a choice (min below max), else null: a range with none draws no cell. */
export const rangeWithChoice = <R extends { min: number; max: number }>(
  range: R | undefined,
): R | null => (range !== undefined && range.max > range.min ? range : null);

/** Whether a list of names is a choice: one name alone is none, so its select is not drawn. */
export const offersChoice = (offered: readonly string[]): boolean => offered.length > 1;

/** What the profile editor draws for a model, by the one rule of the panel: a range with no choice, or a part the model lacks, has no cell. */
interface ProfileCells {
  steps: TrackRange | null;
  /** The cfg track, null when the cfg is fixed. */
  cfg: TrackRange | null;
  /** «Сила з негативом»: the cfg with the negative prompt, only for a model that takes one and whose cfg can change. */
  cfgWithNegative: boolean;
  side: TrackRange | null;
  /** A slider per LoRA of the profile, only for a model that takes LoRAs. */
  loras: boolean;
}

/**
 * The cells of a profile on `info` (the panel’s own rule, read by the panel’s tuning cells and by the profile editor): «Кроки» and «Сила
 * промту» only where their range has a choice, «Сила з негативом» where the model takes a negative and the cfg can change, «Розмір» where the
 * model declares limits, a LoRA slider where it takes LoRAs.
 */
export const profileCells = (
  info: Pick<ModelInfo, 'steps' | 'cfg' | 'limits' | 'supports'>,
): ProfileCells => {
  const cfg = rangeWithChoice(info.cfg);
  return {
    steps: rangeWithChoice(profileRanges(info).steps),
    cfg,
    cfgWithNegative: cfg !== null && info.supports.negative,
    side: profileRanges(info).side,
    loras: info.supports.loras,
  };
};

/** `value` held to the nearest end of `range`: what a number typed beyond the model’s range becomes. */
export const heldToRange = (range: { min: number; max: number }, value: number): number =>
  Math.min(range.max, Math.max(range.min, value));

/** A profile’s «Кроки» slider: the model’s range, the profile’s own number as the fallback of both values. */
function stepsSlider(
  profile: ParamsInfo['profiles'][number],
  ranges: ProfileRanges,
  values: ParamsValues,
): ParamSlider {
  const was = values.recommended.profiles?.[profile.name]?.steps;
  const now = values.effective.profiles?.[profile.name]?.steps;
  return {
    key: `steps:${profile.name}`,
    label: paramLabels().steps,
    ...ranges.steps,
    limit: MAX_STEPS,
    recommended: pick(was, profile.steps),
    value: pick(now, was, profile.steps),
  };
}

/** A profile’s «Розмір» slider in whole pixels inside the limits; null for a model that declares no size limits. */
function sideSlider(
  profile: ParamsInfo['profiles'][number],
  ranges: ProfileRanges,
  values: ParamsValues,
): ParamSlider | null {
  if (ranges.side === null) {
    return null;
  }
  const was = values.recommended.profiles?.[profile.name]?.longSide;
  const now = values.effective.profiles?.[profile.name]?.longSide;
  return {
    key: `longSide:${profile.name}`,
    label: paramLabels().longSide,
    ...ranges.side,
    recommended: pick(was, profile.longSide),
    value: pick(now, was, profile.longSide),
  };
}

/**
 * The tab's rows for a model: «CFG» (the model's range), «Семплер» and «Планувальник» (only where the model offers a choice), then per
 * built-in profile its «Кроки» and, when the manifest declares size limits, «Розмір» in whole pixels. A value the user has not
 * touched is the recommended one.
 */
export function paramRows(info: ParamsInfo, values: ParamsValues): ParamRows {
  const { recommended, effective } = values;
  const ranges = profileRanges(info);
  return {
    cfg: {
      key: 'cfg',
      label: paramLabels().cfg,
      min: info.cfg.min,
      max: info.cfg.max,
      step: info.cfg.step,
      limit: MAX_CFG,
      recommended: pick(recommended.cfg),
      value: pick(effective.cfg, recommended.cfg),
    },
    choices: [choiceOf('sampler', info, values), choiceOf('scheduler', info, values)].filter(
      (one): one is ParamChoice => one !== null,
    ),
    profiles: info.profiles.map((profile) => ({
      name: profile.name,
      label: profileWord(profile.name) ?? profile.label,
      steps: stepsSlider(profile, ranges, values),
      longSide: sideSlider(profile, ranges, values),
    })),
  };
}

/** The `settings.set` patch (`models.params` of one model) that sets one value; a value equal to the recommended one is dropped by the studio. */
export function paramPatch(key: ParamKey, value: number | string): ModelParamsPatch {
  if (key === 'cfg' && typeof value === 'number') {
    return { cfg: value };
  }
  if (key === 'sampler' || key === 'scheduler') {
    return { [key]: String(value) };
  }
  const [field, profile] = key.split(':');
  if (
    profile !== undefined &&
    typeof value === 'number' &&
    (field === 'steps' || field === 'longSide')
  ) {
    return { profiles: { [profile]: { [field]: value } } };
  }
  return {};
}

/** A number as the phone's words and the sliders read it: «5», «3,5». */
export const paramWord = (value: number): string => f().decimal(value);
