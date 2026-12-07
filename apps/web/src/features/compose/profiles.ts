import { w } from '../../shared/i18n/index.ts';
import {
  applyProfile,
  baseProfileOf,
  builtInProfileValues,
  knobsRefusedBy,
  knobsTakenBy,
} from '@onart/contracts';

import { profileWord } from '../../shared/lib/index.ts';

import type { IconName, MenuEntry } from '../../shared/ui/index.ts';
import type { Size } from './size.ts';
import type {
  AppliedProfile,
  KnobValues,
  ModelInfo,
  ModelProfileInfo,
  ProfileValues,
  SavedProfile,
} from '@onart/contracts';

/**
 * One entry of the profile menu: a built-in quality profile of the model or one of the user's saved
 * profiles. A request names only built-in profiles, so every choice carries the built-in one its
 * long side comes from (`base`); a saved profile adds its own steps, cfg and the rest as overrides.
 */
export interface ProfileChoice {
  /** The built-in profile's name, or the saved profile's id. */
  key: string;
  label: string;
  /** The profile's mark in the menu (`profileIcon`). */
  icon: IconName;
  /** One of the user's own profiles (it can be renamed and deleted). */
  own: boolean;
  /** The built-in profile the request is sent with. */
  base: ModelProfileInfo;
  /** What the choice sets: steps and both cfg values always, the rest when the profile has them; only knobs the model takes. */
  values: ProfileValues;
  /** A saved profile holds a knob the model no longer takes: it was left out of `values`, and choosing it says so. */
  bent?: true;
}

/** The marks of the model's profiles that have one of their own; every other model profile wears «Стандарт»'s. */
const PROFILE_ICONS: Readonly<Record<string, IconName>> = {
  sketch: 'profile-sketch',
  standard: 'profile-standard',
  detail: 'profile-detail',
  turbo: 'profile-turbo',
};

/** The mark of the model's profile `name`; the user's own profiles all wear `profile-own`. */
const profileIcon = (name: string): IconName => PROFILE_ICONS[name] ?? 'profile-standard';

/** The profile a request without one uses: the model's marked default, else its first. */
export function defaultProfile(info: ModelInfo): ModelProfileInfo {
  const found = info.profiles.find((profile) => profile.default === true) ?? info.profiles[0];
  if (found === undefined) {
    throw new Error(`model ${info.id} has no profiles`);
  }
  return found;
}

/**
 * The built-in profiles of `info` in their order, then the saved profiles of the model oldest first
 * (the order of the menu, of Alt+1…9 and of the wheel). A saved profile's base is the built-in profile
 * with its long side, else the default one.
 */
export function profileChoices(info: ModelInfo, saved: readonly SavedProfile[]): ProfileChoice[] {
  const builtIn = info.profiles.map((profile): ProfileChoice => ({
    key: profile.name,
    label: profileWord(profile.name) ?? profile.label,
    icon: profileIcon(profile.name),
    own: false,
    base: profile,
    values: { steps: profile.steps, cfg: profile.cfg, cfgWithNegative: profile.cfgWithNegative },
  }));
  const own = saved
    .filter((profile) => profile.model === info.id)
    .map((profile): ProfileChoice => {
      const base = baseProfileOf(profile.values, info) ?? defaultProfile(info);
      const { params, ...rest } = profile.values;
      const taken = knobsTakenBy(info, params);
      return {
        key: profile.id,
        label: profile.name,
        icon: 'profile-own',
        own: true,
        base,
        values: taken === undefined ? rest : { ...rest, params: taken },
        ...(knobsRefusedBy(info, params).length > 0 ? { bent: true as const } : {}),
      };
    });
  return [...builtIn, ...own];
}

/**
 * The profile's own «Розмір» (stored as `longSide`): a saved profile's, else the built-in profile's. It differs
 * from `base.longSide` only for a saved profile whose size no built-in profile has.
 */
export const choiceLongSide = (choice: ProfileChoice): number =>
  choice.values.longSide ?? choice.base.longSide;

/**
 * The values a copy of `choice` keeps: the profile's saved values, never the panel's — an own profile's stored ones, a built-in one's
 * numbers and «Розмір».
 */
export const profileCopyValues = (choice: ProfileChoice): ProfileValues =>
  choice.own ? choice.values : builtInProfileValues(choice.base);

/** The numbers a profile menu row shows on the right: the «Розмір» and the steps. */
export function profileMeta(choice: ProfileChoice): string[] {
  return [
    `${String(choiceLongSide(choice))} px`,
    `${String(choice.values.steps)} ${w().web.shared.lib.plural.step(choice.values.steps)}`,
  ];
}

/** One LoRA of the draft or of a saved profile. */
export interface LoraSetting {
  name: string;
  strength: number;
}

/** The panel values a profile is compared with and saved from. */
export interface PanelValues {
  steps: number;
  cfg: number;
  negativeOn: boolean;
  /**
   * The explicit width and height; null: none, the size follows the ratio and «Розмір»; undefined: the panel
   * has no size row (the model declares no `limits`), so the size is not compared.
   */
  size?: Size | null | undefined;
  /**
   * «Розмір» the user chose; null: the profile's own `longSide`; undefined: the panel has no size row,
   * so it is not compared.
   */
  base?: number | null | undefined;
  sampler: string | null;
  scheduler: string | null;
  /** The model's own knobs the panel moved off their defaults. */
  params?: Readonly<KnobValues>;
  loras: readonly LoraSetting[];
}

const sameLoras = (a: readonly LoraSetting[], b: readonly LoraSetting[]): boolean =>
  a.length === b.length &&
  a.every((lora, i) => lora.name === b[i]?.name && lora.strength === b[i].strength);

/** Whether two sets of knob values hold the same names at the same values. */
const sameParams = (a: Readonly<KnobValues>, b: Readonly<KnobValues>): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  Object.entries(a).every(([name, value]) => b[name] === value);

/** The cfg a profile runs at, with the negative prompt on or off. */
export function profileCfg(choice: ProfileChoice, negativeOn: boolean): number {
  return negativeOn ? choice.values.cfgWithNegative : choice.values.cfg;
}

/** Whether a value the profile sets (`setting`, undefined when it sets none) differs from the panel's. */
const differs = <T>(setting: T | undefined, current: T): boolean =>
  setting !== undefined && setting !== current;

/**
 * Whether the size the user set departs from the profile: an explicit size (a slider moved) does, none does not. A profile holds no
 * ratio and no size (its base is its area), so there is nothing to compare an explicit size with, and a ratio change never departs. A panel
 * that says nothing about the size (`undefined`) is not compared.
 */
const sizeDiffers = (size: Size | null | undefined): boolean => size !== undefined && size !== null;

/** Whether the «Розмір» the user chose differs from the profile's own (a panel without a size row says nothing). */
function baseDiffers(choice: ProfileChoice, base: number | null | undefined): boolean {
  return base !== undefined && (base ?? choice.base.longSide) !== choiceLongSide(choice);
}

/**
 * Which of the two knobs every profile sets (steps, cfg) the panel moved off the profile. Switching the negative on or off moves cfg between
 * the profile's two values, which is not a change. The one rule for «Свій» (`isCustom`) and for the knobs «Детальніше» counts.
 */
export function departedOf(
  panel: Pick<PanelValues, 'steps' | 'cfg' | 'negativeOn'>,
  choice: ProfileChoice,
): { steps: boolean; cfg: boolean } {
  return {
    steps: panel.steps !== choice.values.steps,
    cfg: panel.cfg !== profileCfg(choice, panel.negativeOn),
  };
}

/**
 * Whether the panel has left the profile («Свій»): steps or cfg differ from it, a slider set the size (a «Розмір» other than
 * its own), or any value the profile itself sets differs. Switching the negative on or off moves cfg between the profile's two values, which is
 * not a change; a value the profile does not set (a built-in one sets only steps and cfg) is free.
 */
export function isCustom(panel: PanelValues, choice: ProfileChoice): boolean {
  const { values } = choice;
  const knobs = departedOf(panel, choice);
  return (
    knobs.steps ||
    knobs.cfg ||
    sizeDiffers(panel.size) ||
    baseDiffers(choice, panel.base) ||
    differs(values.sampler, panel.sampler) ||
    differs(values.scheduler, panel.scheduler) ||
    (values.params !== undefined && !sameParams(panel.params ?? {}, values.params)) ||
    (values.loras !== undefined && !sameLoras(panel.loras, values.loras))
  );
}

/**
 * The values a new saved profile keeps: the panel as it is now on top of the base profile. The negative
 * prompt's cfg goes into `cfgWithNegative` and the other cfg stays the profile's.
 */
export function profileValuesOf(panel: PanelValues, choice: ProfileChoice): ProfileValues {
  const { values } = choice;
  return {
    steps: panel.steps,
    cfg: panel.negativeOn ? values.cfg : panel.cfg,
    cfgWithNegative: panel.negativeOn ? panel.cfg : values.cfgWithNegative,
    longSide: panel.base ?? choice.base.longSide,
    ...(panel.sampler === null ? {} : { sampler: panel.sampler }),
    ...(panel.scheduler === null ? {} : { scheduler: panel.scheduler }),
    ...(Object.keys(panel.params ?? {}).length === 0 ? {} : { params: { ...panel.params } }),
    loras: panel.loras.map(({ name, strength }) => ({ name, strength })),
  };
}

/**
 * The panel values a profile sets when it is chosen (a subset of the draft's fields): what `applyProfile` makes of it, with the
 * choice's key. Never a ratio or a size: those are the panel's own.
 */
export interface ProfileSettings extends AppliedProfile {
  profileKey: string;
}

/**
 * What choosing `choice` sets on the panel: `applyProfile` over the choice's values and base. The rest of the panel keeps what
 * the user chose.
 */
export function profileSettings(
  choice: ProfileChoice,
  info: ModelInfo,
  negativeOn: boolean,
): ProfileSettings {
  return {
    profileKey: choice.key,
    ...applyProfile(choice.values, choice.base, info, negativeOn),
  };
}

/** The panel fields a profile sets one by one (an own profile's page writes them as they change). */
export type ProfileField = 'steps' | 'cfg' | 'size' | 'sampler' | 'scheduler' | 'params' | 'loras';

/** The draft fields one `ProfileField` sets. */
export interface ProfileFieldValues {
  steps?: number;
  cfg?: number;
  sizeBase?: number | null;
  sampler?: string;
  scheduler?: string;
  params?: KnobValues;
  loras?: { name: string; strength: number }[];
}

/** What each `ProfileField` makes of what the profile sets: nothing for a value the profile does not hold or the model does not offer. */
const FIELD_VALUES: Readonly<Record<ProfileField, (set: AppliedProfile) => ProfileFieldValues>> = {
  steps: (set) => ({ steps: set.steps }),
  cfg: (set) => ({ cfg: set.cfg }),
  size: (set) => ({ sizeBase: set.sizeBase ?? null }),
  sampler: (set) => (set.sampler === undefined ? {} : { sampler: set.sampler }),
  scheduler: (set) => (set.scheduler === undefined ? {} : { scheduler: set.scheduler }),
  params: (set) => ({ params: set.params ?? {} }),
  loras: (set) => ({ loras: set.loras ?? [] }),
};

/**
 * The draft fields that `field` of `choice` sets and nothing else (the profile's page changed that field of the profile in use):
 * «Розмір» is the profile's own again when it equals the base profile's.
 */
export function profileFieldValues(
  choice: ProfileChoice,
  info: ModelInfo,
  negativeOn: boolean,
  field: ProfileField,
): ProfileFieldValues {
  return FIELD_VALUES[field](applyProfile(choice.values, choice.base, info, negativeOn));
}

/** The value of the profile menu's last row «Рекомендовані налаштування LoRA»: an act, never a profile (it has no key and no place among Alt+1…9). */
export const RECOMMENDED_ROW = 'lora-recommended';

/** The rows that end the profile menu: a divider and the act `label` («Рекомендовані налаштування LoRA»), drawn only while the draft holds a LoRA (`hasLoras`). */
export function recommendedEntries(hasLoras: boolean, label: string): MenuEntry[] {
  return hasLoras
    ? [
        'sep',
        {
          value: RECOMMENDED_ROW,
          label,
          icon: 'lora',
          action: true,
        },
      ]
    : [];
}
