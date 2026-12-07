import { z } from 'zod';

import { PresetIdSchema, ProfileIdSchema, ProjectIdSchema, TimestampSchema } from './ids.ts';

import { KnobValuesSchema } from './knob.ts';
import { CfgSchema, ModelIdSchema } from './manifest.ts';
import { MAX_SEEDS_PER_REQUEST, STYLE_TEXT_MAX } from './request.ts';

import type { PresetId } from './ids.ts';

/** The four shelves of the user's library; `library.changed` names the one that changed. */
export const LIBRARY_KINDS = ['profiles', 'prompt', 'negative', 'style'] as const;

/** The kinds of saved text: a prompt, a negative prompt, or a style (the paragraph a series repeats in every prompt). */
export const PRESET_KINDS = ['prompt', 'negative', 'style'] as const;

/** The kind of a saved text preset. */
export const PresetKindSchema = z.enum(PRESET_KINDS);
/** `prompt`, `negative` or `style`. */
export type PresetKind = z.infer<typeof PresetKindSchema>;

/** The longest profile name (the short name of every library item); a name is trimmed and never empty. */
export const PROFILE_NAME_MAX = 24;
/** The longest preset name; the automatic name of `presets.save` fits it too. */
export const PRESET_NAME_MAX = 24;
/** The longest saved text. */
export const PRESET_TEXT_MAX = STYLE_TEXT_MAX;

/**
 * The key two saved texts are compared by: Unicode-normalised, lower-cased, runs of whitespace folded to one space, trimmed. Two saved
 * texts of one kind and place with one key are the same text: `presets.save` answers the existing one, `presets.update` refuses a copy,
 * and the SPA knows it first.
 */
export const textKey = (text: string): string =>
  text.normalize('NFC').toLowerCase().replaceAll(/\s+/g, ' ').trim();

const ProfileNameSchema = z.string().trim().min(1).max(PROFILE_NAME_MAX);
const PresetNameSchema = z.string().trim().min(1).max(PRESET_NAME_MAX);

/** A name as the studio compares profile names: letter case and spacing ignored. */
const nameKey = (name: string): string => name.toLowerCase().replaceAll(/\s+/g, ' ').trim();

/**
 * The name of a duplicate of the profile called `label`: «<name> <word>», then «<name> <word> 2» … — the first one `taken` (the
 * model's saved names) does not have; `word` is the caller's own («копія» for the SPA in Ukrainian, `copy` for `onart`). The copy of a
 * copy counts from the original («Банер копія» → «Банер копія 2»), and the name is cut to fit the `max` characters the studio
 * allows. A copy made in one language of a copy made in the other keeps both words. The one rule of the SPA and of `onart profile copy`.
 */
export function profileCopyName(
  label: string,
  taken: readonly string[],
  word: string,
  max: number = PROFILE_NAME_MAX,
): string {
  const escaped = word.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const stem =
    label.replace(new RegExp(String.raw`\s+${escaped}(?:\s+\d+)?$`, 'iu'), '').trim() ||
    label.trim();
  const used = new Set(taken.map(nameKey));
  for (let n = 1; ; n += 1) {
    const suffix = n === 1 ? ` ${word}` : ` ${word} ${String(n)}`;
    const name = `${stem.slice(0, Math.max(1, max - suffix.length)).trimEnd()}${suffix}`;
    if (!used.has(nameKey(name))) {
      return name;
    }
  }
}

/** One LoRA a profile applies. */
const ProfileLoraShape = { name: z.string().min(1), strength: z.number() };

/** A profile's LoRAs of `lora` objects (strict for what is authored, plain for what is read back). */
const profileLoras = <T extends z.ZodType>(lora: T) => z.array(lora).max(16).optional();

const ProfileValuesShape = {
  steps: z.int().positive(),
  cfg: CfgSchema,
  /** The cfg used while the negative prompt is on. */
  cfgWithNegative: CfgSchema,
  longSide: z.int().positive().optional(),
  /**
   * Kept only so a stored row or a manifest that still holds a count parses: nothing reads it, and nothing writes it (the count is the
   * panel's own, not a profile's).
   */
  count: z.int().positive().max(MAX_SEEDS_PER_REQUEST).optional(),
  sampler: z.string().min(1).optional(),
  scheduler: z.string().min(1).optional(),
  /** The model's own knobs the profile departs on; a name the model lacks is not applied. */
  params: KnobValuesSchema.optional(),
  loras: profileLoras(z.strictObject(ProfileLoraShape)),
};

/**
 * The panel values a saved profile keeps; everything a profile can set for one model. A profile holds no ratio or exact size
 * (a profile's base is its area): an `aspect` is refused here, and dropped from a row stored with one (`SavedProfileSchema`).
 */
export const ProfileValuesSchema = z.strictObject(ProfileValuesShape);
/** The panel values a saved profile keeps. */
export type ProfileValues = z.infer<typeof ProfileValuesSchema>;

/** The values a change sets on a profile: each key given replaces that value, a key left out (or `undefined`) stays. */
export type ProfileValuesPatch = { [K in keyof ProfileValues]?: ProfileValues[K] | undefined };

/**
 * A profile's `values` with `patch` laid over them: the one merge of the profile's page and `onart profile set`, so both write the
 * whole value set `profiles.update` takes. A value the patch leaves out, or holds as `undefined`, is the profile's own.
 */
export function mergeProfileValues(
  values: ProfileValues,
  patch: ProfileValuesPatch,
): ProfileValues {
  return {
    ...values,
    ...(Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    ) as ProfileValues),
  };
}

/** A saved profile of the user, belonging to one model. */
export const SavedProfileSchema = z.object({
  id: ProfileIdSchema,
  model: ModelIdSchema,
  name: z.string().min(1),
  /** Read back leniently: a key a newer version wrote is dropped, not an error. */
  values: z.object({ ...ProfileValuesShape, loras: profileLoras(z.object(ProfileLoraShape)) }),
  createdAt: TimestampSchema,
});
/** A saved profile of the user. */
export type SavedProfile = z.infer<typeof SavedProfileSchema>;

/** Input of `profiles.list`: every profile, or the ones of `model`. */
export const ProfilesListInputSchema = z.strictObject({ model: ModelIdSchema.optional() });

/** Input of `profiles.save`: a new profile; a name the model already has is `CONFLICT`. */
export const ProfileSaveInputSchema = z.strictObject({
  model: ModelIdSchema,
  name: ProfileNameSchema,
  values: ProfileValuesSchema,
});
/** Input of `profiles.save`. */
export type ProfileSaveInput = z.infer<typeof ProfileSaveInputSchema>;

/** Input of `profiles.update`: the panel values written into an existing profile (name and model stay). */
export const ProfileUpdateInputSchema = z.strictObject({
  id: ProfileIdSchema,
  values: ProfileValuesSchema,
});
/** Input of `profiles.update`. */
export type ProfileUpdateInput = z.infer<typeof ProfileUpdateInputSchema>;

/** Input of `profiles.rename`. */
export const ProfileRenameInputSchema = z.strictObject({
  id: ProfileIdSchema,
  name: ProfileNameSchema,
});
/** Input of `profiles.rename`. */
export type ProfileRenameInput = z.infer<typeof ProfileRenameInputSchema>;

/** A saved prompt, negative or style: a chip in the SPA. The built-in negatives are ordinary rows. */
export const PresetSchema = z.object({
  id: PresetIdSchema,
  kind: PresetKindSchema,
  name: z.string().min(1),
  text: z.string().min(1),
  /** The project the text belongs to; absent = global, offered in every project. */
  projectId: ProjectIdSchema.optional(),
  /** Seeded with the studio (the seven negatives, {@link BUILTIN_NEGATIVES}): edited, renamed and deleted like any other; `presets.restoreBuiltin` brings the originals back. */
  builtin: z.boolean(),
});
/** A saved prompt, negative or style. */
export type Preset = z.infer<typeof PresetSchema>;

/**
 * Input of `presets.list`: the chips of one kind in their order. With `projectId` the project's own come first, then the
 * global ones; without it only the global ones (an anonymous session has no project).
 */
export const PresetsListInputSchema = z.strictObject({
  kind: PresetKindSchema,
  projectId: ProjectIdSchema.optional(),
});
/** Input of `presets.list`. */
export type PresetsListInput = z.infer<typeof PresetsListInputSchema>;

/**
 * Input of `presets.save`. Without `name` the studio names it from the first meaningful words
 * (at most 24 characters, cut at a word). `index` puts the new chip at that place of its kind (0 = first; past the end
 * = last), in the same step as the save: the undo of a delete brings the text back where it was in one call;
 * absent = after the last chip. `projectId` makes the text the project's own (an unknown project is `NOT_FOUND`);
 * absent = global. The same text is kept once per kind and place (global, or one project); `index` counts in that place.
 */
export const PresetSaveInputSchema = z.strictObject({
  kind: PresetKindSchema,
  projectId: ProjectIdSchema.optional(),
  index: z.int().nonnegative().max(500).optional(),
  text: z
    .string()
    .max(PRESET_TEXT_MAX)
    .refine((text) => text.trim() !== '', { message: 'Expected a text' }),
  name: PresetNameSchema.optional(),
  /** The word a text with no word of its own is named by (the caller's language); absent: the studio's own word of the kind. */
  fallback: PresetNameSchema.optional(),
});
/** Input of `presets.save`. */
export type PresetSaveInput = z.infer<typeof PresetSaveInputSchema>;

/**
 * Output of `presets.save`: the saved preset, or — when the same text (ignoring case and runs of
 * whitespace) was already there — the existing one with `duplicate: true` and nothing added.
 */
export const PresetSaveResultSchema = z.object({ preset: PresetSchema, duplicate: z.boolean() });
/** Output of `presets.save`. */
export type PresetSaveResult = z.infer<typeof PresetSaveResultSchema>;

/** Input of `presets.rename`. */
export const PresetRenameInputSchema = z.strictObject({
  id: PresetIdSchema,
  name: PresetNameSchema,
});
/** Input of `presets.rename`. */
export type PresetRenameInput = z.infer<typeof PresetRenameInputSchema>;

/**
 * Input of `presets.update`: the whole `text` goes into the preset (trimmed), its name and kind
 * stay. Same limits as `presets.save`.
 */
export const PresetUpdateInputSchema = z.strictObject({
  id: PresetIdSchema,
  text: z
    .string()
    .max(PRESET_TEXT_MAX)
    .refine((text) => text.trim() !== '', { message: 'Expected a text' }),
});
/** Input of `presets.update`. */
export type PresetUpdateInput = z.infer<typeof PresetUpdateInputSchema>;

/**
 * The typed `details` of the `CONFLICT` of `presets.update`: `duplicate` when another preset of the kind already holds
 * the text (`id` is that preset), so the SPA can flash it; `builtin` when the preset is a built-in negative, which keeps its
 * text (`id` is that preset).
 */
export const PresetUpdateRefusalSchema = z.discriminatedUnion('reason', [
  z.object({ reason: z.literal('duplicate'), id: PresetIdSchema }),
  z.object({ reason: z.literal('builtin'), id: PresetIdSchema }),
]);
/** The typed `details` of a refused `presets.update`. */
export type PresetUpdateRefusal = z.infer<typeof PresetUpdateRefusalSchema>;

/** One of the negatives the studio ships: its id, name and text as they were first saved (the first migration seeds the same seven). */
export interface BuiltinNegative {
  readonly id: PresetId;
  readonly name: string;
  readonly text: string;
}

/** The seven built-in negatives in their order; `presets.restoreBuiltin` writes them back, and the menu offers that while the list differs from them. */
export const BUILTIN_NEGATIVES: readonly BuiltinNegative[] = [
  {
    id: 'pre_nb00000001',
    name: 'Загальне',
    text: 'blurry, low quality, jpeg artifacts, noise, banding, oversharpened, watermark, signature, logo, cropped',
  },
  {
    id: 'pre_nb00000002',
    name: 'Люди',
    text: 'bad anatomy, deformed hands, extra fingers, missing fingers, fused fingers, extra limbs, distorted face, asymmetric eyes, plastic skin, oversmoothed skin, uncanny expression',
  },
  {
    id: 'pre_nb00000003',
    name: 'Предмети',
    text: 'warped geometry, melted edges, duplicate objects, floating objects, wrong reflections, broken perspective, low detail, dust and scratches',
  },
  {
    id: 'pre_nb00000004',
    name: 'Пейзаж',
    text: 'tilted horizon, hdr halos, oversaturated sky, cluttered foreground, blurry horizon, repeated trees, noisy sky',
  },
  {
    id: 'pre_nb00000005',
    name: 'Графіка',
    text: 'photorealistic, 3d render, noisy gradients, messy lines, extra strokes, misaligned shapes, blurry edges, uneven outlines',
  },
  {
    id: 'pre_nb00000006',
    name: '3D',
    text: 'low poly artifacts, broken topology, z-fighting, wrong shadows, fireflies, noisy render, plastic material, clipping',
  },
  {
    id: 'pre_nb00000007',
    name: 'Без тексту',
    text: 'text, letters, words, captions, typography, watermark, logo, signature',
  },
];

/**
 * The built-in negatives that `presets` (the global negatives) lacks or holds changed (another name or text): empty while all seven
 * stand as shipped. One whose row is gone stands when a row with its name and text is there (a delete that was undone makes a new row).
 */
export const changedBuiltinNegatives = (presets: readonly Preset[]): readonly BuiltinNegative[] =>
  BUILTIN_NEGATIVES.filter((original) => {
    const held =
      presets.find((one) => one.id === original.id) ??
      presets.find((one) => one.name === original.name && one.text === original.text);
    return held?.name !== original.name || held.text !== original.text;
  });

/** The answer of `presets.restoreBuiltin`: the ids of the built-in negatives it wrote back (deleted ones made again, changed ones reset); empty when all stood as shipped. */
export const PresetRestoreResultSchema = z.object({ restored: z.array(PresetIdSchema) });
/** The answer of `presets.restoreBuiltin`. */
export type PresetRestoreResult = z.infer<typeof PresetRestoreResultSchema>;

/** The most presets one `presets.reorder` call names. */
const MAX_PRESETS_PER_REORDER = 500;

/**
 * Input of `presets.reorder`: `ids` go first in this order, the presets of the kind it leaves out
 * keep their order after them (a chip saved meanwhile is not lost). `projectId` names the list the ids come from (as in
 * `presets.list`: the project's own and the global ones); the answer is that list.
 */
export const PresetReorderInputSchema = z.strictObject({
  kind: PresetKindSchema,
  projectId: ProjectIdSchema.optional(),
  ids: z.array(PresetIdSchema).min(1).max(MAX_PRESETS_PER_REORDER),
});
/** Input of `presets.reorder`. */
export type PresetReorderInput = z.infer<typeof PresetReorderInputSchema>;

/**
 * Data of `library.changed`: the shelf whose content changed, so the SPA refetches that list
 * (`profiles`, or the chips of `prompt`, `negative` or `style`).
 */
export const LibraryChangeSchema = z.object({ kind: z.enum(LIBRARY_KINDS) });
/** Data of a `library.changed` event. */
export type LibraryChange = z.infer<typeof LibraryChangeSchema>;
