import { z } from 'zod';

import { LoraTriggerSourceSchema } from './lora.ts';
import { ModelIdSchema } from './manifest.ts';
import { applyProfile } from './profile-expansion.ts';
import { largestAreaSide } from './size-at-area.ts';

import type { ModelInfo, ModelProfileInfo } from './model-info.ts';
import type { AppliedProfile } from './profile-expansion.ts';

/** Where a recommended value was read: `file` (the safetensors header's own key) or `readme` (a line of the card). */
export const RecommendedSourceSchema = z.enum(['file', 'readme']);
/** Where a recommended value was read. */
export type RecommendedSource = z.infer<typeof RecommendedSourceSchema>;

/** One value a LoRA recommends, with where it was read and, when known, the line (or `key: value`) that states it. */
const recommended = <T extends z.ZodType>(value: T) =>
  z.object({ value, source: RecommendedSourceSchema, line: z.string().min(1).optional() });

/**
 * What one installed LoRA's own file and card recommend for drawing with it (`loras.recommended`): each value present only when
 * its source states it for drawing, never a training record. `triggerWords` are the effective ones (`triggerSource` says whose);
 * words guessed from the examples are not carried.
 */
export const LoraRecommendationSchema = z.object({
  /** The catalog name of the file. */
  name: z.string().min(1),
  strength: recommended(z.number()).optional(),
  steps: recommended(z.int().positive()).optional(),
  cfg: recommended(z.number().nonnegative()).optional(),
  sampler: recommended(z.string().min(1)).optional(),
  scheduler: recommended(z.string().min(1)).optional(),
  /** The long side of the frame to draw at, in px. */
  longSide: recommended(z.int().positive()).optional(),
  triggerWords: z.array(z.string().min(1)),
  triggerSource: LoraTriggerSourceSchema.nullable(),
});
/** What one installed LoRA's own file and card recommend. */
export type LoraRecommendation = z.infer<typeof LoraRecommendationSchema>;

/** Input of `loras.recommended`: the model the LoRA is judged for (its samplers, schedulers and sizes) and the catalog name. */
export const LoraRecommendedInputSchema = z.strictObject({
  model: ModelIdSchema,
  name: z.string().min(1),
});
/** Input of `loras.recommended`. */
export type LoraRecommendedInput = z.infer<typeof LoraRecommendedInputSchema>;

/** The request-wide settings a LoRA may recommend: one value for the whole request, so two LoRAs may disagree on them. */
const SHARED = ['steps', 'cfg', 'sampler', 'scheduler', 'longSide'] as const;

/** One of the settings the chosen LoRAs share. */
export type RecommendedSetting = (typeof SHARED)[number];

/** What pressing «recommended» sets for the chosen LoRAs on a model. */
export interface RecommendedProfile {
  /** The LoRAs that state a strength, each with its own. */
  loras: { name: string; strength: number }[];
  steps?: number;
  /** The cfg of a run with no negative prompt. */
  cfg?: number;
  /** The cfg of a run with a negative prompt: the model's own raise when the cfg is 1 (set with `cfg`). */
  cfgWithNegative?: number;
  sampler?: string;
  scheduler?: string;
  /** The long side to draw at, held inside the model's limits. */
  longSide?: number;
  /** The trigger words of every chosen LoRA, each once, in the LoRAs' order. */
  triggerWords: string[];
  /** The settings left alone because the chosen LoRAs state different values. */
  conflicts: RecommendedSetting[];
  /** Nothing at all to set: no strength, no setting, no trigger word. */
  empty: boolean;
}

/** A comparison key that ignores letter case, spaces and punctuation (`Euler A` is `euler_a`). */
export const looseKey = (text: string): string => text.toLowerCase().replaceAll(/[^a-z0-9]/g, '');

/** The model's own spelling of a sampler or scheduler a card named, or `undefined` when the model lists none like it. */
export const offeredName = (offered: readonly string[], named: string): string | undefined =>
  offered.find((one) => looseKey(one) === looseKey(named));

/** A value of one LoRA the model can take, in the model's own terms: out-of-range steps and cfg, an unlisted sampler are not taken. */
const takenValue = (
  setting: RecommendedSetting,
  value: number | string,
  info: Pick<ModelInfo, 'steps' | 'cfg' | 'samplers' | 'schedulers' | 'limits'>,
): number | string | undefined => {
  if (typeof value === 'string') {
    return offeredName(setting === 'sampler' ? info.samplers : info.schedulers, value);
  }
  if (setting === 'steps' || setting === 'cfg') {
    const range = info[setting];
    return value >= range.min && value <= range.max ? value : undefined;
  }
  const { limits } = info;
  return limits === undefined
    ? value
    : Math.min(largestAreaSide(limits), Math.max(limits.minSide, value));
};

/** The values the chosen LoRAs state for one setting, as the model takes them. */
const statedFor = (
  recs: readonly LoraRecommendation[],
  setting: RecommendedSetting,
  info: Parameters<typeof takenValue>[2],
): (number | string)[] =>
  recs.flatMap((rec) => {
    const stated = rec[setting]?.value;
    const taken = stated === undefined ? undefined : takenValue(setting, stated, info);
    return taken === undefined ? [] : [taken];
  });

/** The cfg a run with a negative prompt takes: the model's raise stays when the recommended cfg is the plain 1 or less. */
const cfgWithNegative = (cfg: number, info: Pick<ModelInfo, 'profiles'>): number => {
  const base = info.profiles.find((one) => one.default === true) ?? info.profiles[0];
  return base !== undefined && cfg <= 1 && base.cfgWithNegative > base.cfg
    ? base.cfgWithNegative
    : cfg;
};

/**
 * What the chosen LoRAs' recommendations set on `info` (the one owner for the panel and `onart run --lora-recommended`): each LoRA
 * that states a strength gets its own; steps, cfg, sampler, scheduler and size are set only when every chosen LoRA that states a
 * value the model can take states the same one, else the setting is left alone and named in `conflicts`. The trigger words are the
 * LoRAs' own, each once. Pure.
 */
export function recommendedProfile(
  recs: readonly LoraRecommendation[],
  info: Pick<ModelInfo, 'steps' | 'cfg' | 'samplers' | 'schedulers' | 'limits' | 'profiles'>,
): RecommendedProfile {
  const loras = recs.flatMap((rec) =>
    rec.strength === undefined ? [] : [{ name: rec.name, strength: rec.strength.value }],
  );
  const values = SHARED.map((setting) => ({ setting, stated: statedFor(recs, setting, info) }));
  const agreed = values.filter(({ stated }) => new Set(stated.map(String)).size === 1);
  const conflicts = values
    .filter(({ stated }) => new Set(stated.map(String)).size > 1)
    .map(({ setting }) => setting);
  const set = Object.fromEntries(
    agreed.map(({ setting, stated }) => [setting, stated[0]]),
  ) as Partial<Pick<RecommendedProfile, RecommendedSetting>>;
  const { cfg } = set;
  const triggerWords = [...new Set(recs.flatMap((rec) => rec.triggerWords))];
  return {
    loras,
    ...set,
    ...(cfg === undefined ? {} : { cfgWithNegative: cfgWithNegative(cfg, info) }),
    triggerWords,
    conflicts,
    empty: loras.length === 0 && agreed.length === 0 && triggerWords.length === 0,
  };
}

/**
 * What `recommended` sets on `info` through the profile's own path (`applyProfile`, so the cfg follows the negative prompt's state and a
 * sampler or scheduler is kept only when the model lists it): the stated steps, cfg, sampler, scheduler and size on top of `base`, the
 * built-in profile the run sits on. A setting the LoRAs did not state comes out as the profile's own, so a caller takes only the ones
 * `recommended` names. The one owner for the panel and `onart run --lora-recommended`.
 */
export function recommendedApplied(
  recommended: RecommendedProfile,
  base: ModelProfileInfo,
  info: ModelInfo,
  negativeOn: boolean,
): AppliedProfile {
  return applyProfile(
    {
      steps: recommended.steps ?? base.steps,
      cfg: recommended.cfg ?? base.cfg,
      cfgWithNegative: recommended.cfgWithNegative ?? base.cfgWithNegative,
      ...(recommended.longSide === undefined ? {} : { longSide: recommended.longSide }),
      ...(recommended.sampler === undefined ? {} : { sampler: recommended.sampler }),
      ...(recommended.scheduler === undefined ? {} : { scheduler: recommended.scheduler }),
    },
    base,
    info,
    negativeOn,
  );
}

/** `text` with the characters a pattern reads as syntax made plain. */
const literal = (text: string): string => text.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`);

/** Whether `prompt` holds `word` as a whole word (or phrase), ignoring letter case: `ink` is not in `think`. */
const holdsWord = (prompt: string, word: string): boolean =>
  new RegExp(String.raw`(?<![\p{L}\p{N}_])${literal(word)}(?![\p{L}\p{N}_])`, 'iu').test(prompt);

/**
 * `prompt` with the trigger `words` it does not hold yet added at its end, comma separated; a word already in it (as a whole word, in
 * any letter case) is not added again, and the prompt's own text is never changed. `added` names the words that went in. The one owner for the
 * panel and `onart run --lora-recommended`.
 */
export function addTriggerWords(
  prompt: string,
  words: readonly string[],
): { text: string; added: string[] } {
  const added = words.filter((word) => !holdsWord(prompt, word));
  return {
    text: added.length === 0 ? prompt : [prompt.trim(), ...added].filter(Boolean).join(', '),
    added,
  };
}
