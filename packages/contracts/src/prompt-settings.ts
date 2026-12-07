import { z } from 'zod';

import { AREA_KINDS } from './area-mask.ts';
import { ID_ALPHABET, ID_PREFIXES, PromptProfileMadeIdSchema, WorkspaceIdSchema } from './ids.ts';
import { WORKSPACE_NAME_MAX } from './workspace.ts';

import type { AreaKind } from './area-mask.ts';

/**
 * The tasks the assistant writes prompts for, in the order the «Промти» section lists them: a new prompt, an edit of the prompt the user has,
 * the description of a picture, the change inside the area of the current frame, the background behind an object the user removes, and the
 * description of one detail area's crop (what it shows, never an instruction), which the detail pass redraws that area from.
 */
export const PROMPT_MODES = ['create', 'edit', 'describe', 'area', 'remove', 'detail'] as const;
/** The schema of one mode. */
export const PromptModeSchema = z.enum(PROMPT_MODES);
/** One task of the assistant that has a text of its own. */
export type PromptMode = z.infer<typeof PromptModeSchema>;

/**
 * The most characters of one mode's text: far above the shipped texts (about 6,000), so it only stops a wrong paste (a file, a page)
 * and never a text a person wrote.
 */
export const PROMPT_TEXT_MAX = 20_000;

const PromptTextSchema = z.string().max(PROMPT_TEXT_MAX);

/**
 * The switches that let the assistant see the pictures of a request when it writes a new prompt or edits one: «Показувати асистенту
 * зображення» of «Новий промт» and «Правка» (on unless the profile holds `false`). The other modes always see their picture: the
 * description, and the area kinds' assistant, which writes from the frame and the area by its route.
 */
export const PROMPT_PICTURE_SWITCHES = {
  create: 'createPictures',
  edit: 'editPictures',
} as const satisfies Partial<Record<PromptMode, string>>;

/** The keys of the switches, as a profile holds them. */
export const PROMPT_PICTURE_KEYS = Object.values(PROMPT_PICTURE_SWITCHES);

const PicturesSwitchSchema = z.boolean();

/**
 * The keys of the area kinds' ready texts, by kind: the prompt the model draws an area from when the area has no text of his and the
 * assistant does not write it (its route is off, or the assistant is absent, off or blind). They are texts for the image model, not for
 * the assistant.
 */
export const AREA_PROMPTS = {
  remove: 'areaRemove',
  edit: 'areaFix',
  detail: 'areaDetail',
} as const satisfies Record<AreaKind, string>;

/** The keys of the area kinds' ready texts, as a profile holds them. */
export const AREA_PROMPT_KEYS = Object.values(AREA_PROMPTS);
/** The key of one area kind's ready text. */
export type AreaPromptKey = (typeof AREA_PROMPT_KEYS)[number];

/** Every key that holds a text: the assistant's modes, then the area kinds' ready texts. */
export const PROMPT_TEXT_KEYS = [...PROMPT_MODES, ...AREA_PROMPT_KEYS] as const;
/** The key of one text of a profile. */
export type PromptTextKey = (typeof PROMPT_TEXT_KEYS)[number];

/** One optional text per key: what a profile, its patch and the legacy sets share. */
const modeTexts = Object.fromEntries(
  PROMPT_TEXT_KEYS.map((key) => [key, PromptTextSchema.optional()]),
) as Record<PromptTextKey, z.ZodOptional<z.ZodString>>;

/** The picture switches of a profile and of its patch: only a `false` is kept in the file, absent means on, a patch's `true` removes the key. */
const picturesSwitches = Object.fromEntries(
  PROMPT_PICTURE_KEYS.map((key) => [key, PicturesSwitchSchema.optional()]),
) as Record<(typeof PROMPT_PICTURE_KEYS)[number], z.ZodOptional<z.ZodBoolean>>;

/**
 * Whether the assistant writes an area kind's prompt when the area has no text of his and no «Задум» (the switch «Промт пише асистент»),
 * by default: as the studio did before profiles, only the detail areas'.
 */
export const AREA_ROUTE_DEFAULTS = {
  remove: false,
  edit: false,
  detail: true,
} as const satisfies Record<AreaKind, boolean>;

/** The area kinds' switches of a profile: only a departure from {@link AREA_ROUTE_DEFAULTS} is kept in the file. */
const AreaRoutesSchema = z.partialRecord(z.enum(AREA_KINDS), z.boolean());

/** The built-in profile: the studio's shipped texts with his departures; it is never deleted or renamed, and a workspace with no other uses it. */
export const STANDARD_PROMPT_PROFILE = 'standard';

/** A prompt profile's id: `standard`, or `prp_…` for one he made. */
export const PromptProfileIdSchema = z.union([
  z.literal(STANDARD_PROMPT_PROFILE),
  PromptProfileMadeIdSchema,
]);
/** A prompt profile's id. */
export type PromptProfileId = z.infer<typeof PromptProfileIdSchema>;

/**
 * The id of a profile he makes, from `ID_RANDOM_LENGTH` random bytes the caller draws (this package holds no randomness): the prefix and one
 * character of the id alphabet a byte (its length divides 256, so none is likelier).
 */
export function promptProfileIdOf(bytes: ArrayLike<number>): PromptProfileId {
  const random = Array.from(bytes, (byte) => ID_ALPHABET.charAt(byte % ID_ALPHABET.length));
  return `${ID_PREFIXES.promptProfile}_${random.join('')}` as PromptProfileId;
}

/** The most characters of a profile's name: a workspace's, since a profile moved from a workspace's own set carries its name. */
export const PROMPT_PROFILE_NAME_MAX = WORKSPACE_NAME_MAX;

const ProfileNameSchema = z.string().trim().min(1).max(PROMPT_PROFILE_NAME_MAX);

/** The key of the anonymous session in the mapping: the session's kind, never a session's id, so its profile outlives a session. */
export const ANONYMOUS_PROMPTS_KEY = 'anonymous';

/** Who uses a profile: a workspace's id, or `anonymous` for the anonymous session. */
export const PromptWorkspaceKeySchema = z.union([
  WorkspaceIdSchema,
  z.literal(ANONYMOUS_PROMPTS_KEY),
]);
/** Who uses a profile: a workspace's id, or `anonymous`. */
export type PromptWorkspaceKey = z.infer<typeof PromptWorkspaceKeySchema>;

/**
 * One prompt profile as the file holds it: his name (absent on `standard`, whose name comes from the words), and only what departs from
 * the shipped state: the texts he changed, a picture switch he turned off, an area kind's route he flipped.
 */
export const PromptProfileSchema = z.strictObject({
  name: ProfileNameSchema.optional(),
  ...modeTexts,
  ...picturesSwitches,
  routes: AreaRoutesSchema.optional(),
});
/** One prompt profile as the file holds it. */
export type PromptProfile = z.infer<typeof PromptProfileSchema>;

/**
 * The «Промти» section as `settings.get` shows it: the profiles (a `standard` with no departure may be absent) and which profile each
 * workspace and the anonymous session use (absent: `standard`). A call takes the profile of its project's workspace; with no project, `standard`.
 */
export const PromptsSettingsSchema = z.strictObject({
  profiles: z.partialRecord(PromptProfileIdSchema, PromptProfileSchema).optional(),
  assign: z.partialRecord(PromptWorkspaceKeySchema, PromptProfileIdSchema).optional(),
});
/** The «Промти» section as settings show it. */
export type PromptsSettings = z.infer<typeof PromptsSettingsSchema>;

/**
 * A change of one profile: a missing key stays; an empty text, or one equal to the shipped text, puts the shipped text back; a picture
 * switch's `true` and a route equal to its default drop the departure. A profile id the file does not hold is made by the patch, as a
 * copy of `copyOf` (its texts, switches and routes) when given, then the rest of the patch on top; `standard` takes no `name`.
 */
export const PromptProfilePatchSchema = z.strictObject({
  name: ProfileNameSchema.optional(),
  copyOf: PromptProfileIdSchema.optional(),
  ...modeTexts,
  ...picturesSwitches,
  routes: AreaRoutesSchema.optional(),
});
/** A change of one profile. */
export type PromptProfilePatch = z.input<typeof PromptProfilePatchSchema>;

/**
 * A change of the «Промти» section: each profile's patch by its id, `null` deleting a profile (refused for `standard`; the workspaces that
 * used it go back to `standard` in the same write), and the mapping by workspace, `null` putting one back on `standard`.
 */
export const PromptsSettingsPatchSchema = z.strictObject({
  profiles: z.partialRecord(PromptProfileIdSchema, PromptProfilePatchSchema.nullable()).optional(),
  assign: z.partialRecord(PromptWorkspaceKeySchema, PromptProfileIdSchema.nullable()).optional(),
});
/** A change of the «Промти» section. */
export type PromptsSettingsPatch = z.input<typeof PromptsSettingsPatchSchema>;

/** Where a text in force comes from: the studio's shipped text, or a departure of the profile. */
export const PROMPT_TEXT_SOURCES = ['shipped', 'departure'] as const;

/** One text in force and where it comes from. */
export const PromptTextViewSchema = z.strictObject({
  text: z.string(),
  source: z.enum(PROMPT_TEXT_SOURCES),
});
/** One text in force. */
export type PromptTextView = z.infer<typeof PromptTextViewSchema>;

/** Input of `settings.prompts`: the profile whose texts are shown; absent, the profile `workspace` uses; with neither, `standard`. */
export const PromptTextsInputSchema = z.strictObject({
  profile: PromptProfileIdSchema.optional(),
  workspace: PromptWorkspaceKeySchema.optional(),
});
/** Input of `settings.prompts`. */
export type PromptTextsInput = z.infer<typeof PromptTextsInputSchema>;

/**
 * The answer of `settings.prompts`: the profile shown, each text it runs with now, its picture switches and its area kinds' routes in force
 * (defaults filled in), and who uses it.
 */
export const PromptTextsSchema = z.strictObject({
  profile: PromptProfileIdSchema,
  texts: z.strictObject(
    Object.fromEntries(PROMPT_TEXT_KEYS.map((key) => [key, PromptTextViewSchema])) as Record<
      PromptTextKey,
      typeof PromptTextViewSchema
    >,
  ),
  pictures: z.strictObject({ createPictures: z.boolean(), editPictures: z.boolean() }),
  routes: z.strictObject({ remove: z.boolean(), edit: z.boolean(), detail: z.boolean() }),
  usedBy: z.array(PromptWorkspaceKeySchema),
});
/** The texts in force of one profile. */
export type PromptTexts = z.infer<typeof PromptTextsSchema>;

/** Who writes an area's prompt: his own text as it is, the assistant by the kind's instruction, or the kind's ready text. */
export type AreaRoute = 'typed' | 'assistant' | 'ready';

/**
 * Who writes an area's prompt, the rule every door follows: a prompt he typed goes as it is; a «Задум» always goes through the assistant;
 * otherwise the kind's switch decides. When the route says `assistant` and the assistant is absent, off or blind, the caller sends the
 * ready text and says why.
 */
export function areaRouteOf(
  routes: Partial<Record<AreaKind, boolean>> | undefined,
  kind: AreaKind,
  area: { prompt: string; idea: string },
): AreaRoute {
  if (area.prompt.trim() !== '') {
    return 'typed';
  }
  if (area.idea.trim() !== '') {
    return 'assistant';
  }
  return (routes?.[kind] ?? AREA_ROUTE_DEFAULTS[kind]) ? 'assistant' : 'ready';
}
