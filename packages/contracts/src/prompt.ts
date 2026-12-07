import { z } from 'zod';

import { AssetIdSchema, FrameIdSchema, LlmTaskIdSchema, ProjectIdSchema } from './ids.ts';
import { ModelIdSchema } from './manifest.ts';
import { DetailBoundsSchema } from './area-mask.ts';
import { ImageRefSchema, LoraUseSchema } from './request.ts';
import { LlmModelOverridesSchema } from './settings.ts';

/** The most LoRAs a helper call may name: the draft's own cap. */
const MAX_HELPER_LORAS = 16;

/**
 * The draft's model and LoRAs a helper call carries: the studio gathers each LoRA's trigger
 * words and card notes itself, so the caller sends names only. `loras` without `model` is refused; an unknown model, a
 * LoRA that is gone or one the model cannot take is skipped by the studio, never an error.
 */
const helperLoras = {
  /** The model the draft is for: the helper writes for it (absent or unknown: for no particular model); needed to read its LoRAs. */
  model: ModelIdSchema.optional(),
  /** The LoRAs of the draft, in order (strength 0 means "off" and is left out). */
  loras: z.array(LoraUseSchema).max(MAX_HELPER_LORAS).optional(),
} as const;

/** The most pictures a helper call may carry: more than any mode takes; the studio sends the helper as many as its context holds. */
const MAX_HELPER_PICTURES = 16;

/** What a picture of the request is, for the helper: the base of an edit, the start picture of a generation, a mode's other input, a reference or the style picture. */
export const PROMPT_PICTURE_ROLES = ['base', 'start', 'input', 'reference', 'style'] as const;
/** The schema of a picture's role. */
export const PromptPictureRoleSchema = z.enum(PROMPT_PICTURE_ROLES);
/** What a picture of the request is, for the helper. */
export type PromptPictureRole = z.infer<typeof PromptPictureRoleSchema>;

/** One picture of the request a helper call carries: a frame or an imported asset, and what it is. */
export const PromptPictureSchema = z.strictObject({
  role: PromptPictureRoleSchema,
  image: ImageRefSchema,
  /**
   * The area painted on this picture (a mask file, red = the area): the helper sees the picture with the area's contour drawn in red, for
   * its eyes only (nothing is saved or drawn on a frame). Meant for the base; absent: the picture as it is.
   */
  area: AssetIdSchema.optional(),
});
/** One picture of the request a helper call carries. */
export type PromptPicture = z.infer<typeof PromptPictureSchema>;

/**
 * The sampling of ONE helper call: any of the five values a studio-run model's card sets, each inside
 * `LLM_SAMPLING_RANGES`. A value given here wins over the family profile and the model's own for this call alone; nothing is
 * stored, and a call without it is unchanged. An external server is sent the temperature alone, as always.
 */
export const PromptSamplingSchema = LlmModelOverridesSchema.omit({ context: true });
/** The sampling of one helper call. */
export type PromptSampling = z.infer<typeof PromptSamplingSchema>;

/** The languages the helper's note is written in. */
export const PROMPT_LANGUAGES = ['uk', 'en'] as const;
/** The language of the helper's note. */
export const PromptLanguageSchema = z.enum(PROMPT_LANGUAGES);
/** The language of the helper's note. */
export type PromptLanguage = z.infer<typeof PromptLanguageSchema>;

const helperLanguage = {
  /** The language of the note the helper writes (a device sends its own); absent: English. */
  language: PromptLanguageSchema.optional(),
} as const;

const helperSampling = {
  /** Sampling values for this call only (temperature, top-p, top-k, min-p, presence penalty). */
  sampling: PromptSamplingSchema.optional(),
} as const;

const LORAS_NEED_MODEL = {
  message: 'give the model the LoRAs are for',
  path: ['model'],
};

/**
 * The area kinds whose prompt `prompt.correct` writes (the detail areas' own go through `prompt.detail`): `edit` runs the `area`
 * mode's text, `remove` the `remove` mode's.
 */
export const PROMPT_AREA_KINDS = ['edit', 'remove'] as const;
/** The schema of an area kind `prompt.correct` writes for. */
export const PromptAreaKindSchema = z.enum(PROMPT_AREA_KINDS);
/** An area kind `prompt.correct` writes for. */
export type PromptAreaKind = z.infer<typeof PromptAreaKindSchema>;

/** The longest any one prompt text may be: far above a real prompt, below a pasted book. */
const MAX_PROMPT_CHARS = 20_000;

const PromptText = z.string().max(MAX_PROMPT_CHARS);

/**
 * Input of `prompt.correct`, the prompt helper. The studio works the case out
 * from it: a blank `positive` is "write a new prompt" (the `instruction` is the brief), a
 * `positive` with text is "edit it" (the `instruction` is the change; empty means "improve").
 * `negative` is present exactly when the caller's negative prompt is open: `''` asks for a new
 * one, text asks to edit it, absent leaves the negative untouched and out of the answer.
 */
export const PromptCorrectInputSchema = z
  .strictObject({
    positive: PromptText,
    /** Present exactly when the negative prompt is open; `''` means "write one". */
    negative: PromptText.optional(),
    /** The brief (blank positive) or the change (positive with text); empty or absent in an edit means "improve". */
    instruction: PromptText.optional(),
    /** The id the caller gives the call's queue task, so it can find the task in `queue.status` and take it off with `llm.cancel`; the studio picks one when absent. */
    taskId: LlmTaskIdSchema.optional(),
    /**
     * The project the draft belongs to: the call's queue task names it, so a call of the anonymous session stays
     * the session's (its queue label, its log lines). Absent: the call belongs to no project.
     */
    projectId: ProjectIdSchema.optional(),
    /**
     * The pictures of the request the draft is for, in its mode's order (the base or start picture, the named inputs, the
     * references, the style picture). With the setting on, the helper sees as many as its context holds, in this order, and the note says
     * how many it saw; a helper without vision writes from the text alone. Absent or empty: none.
     */
    pictures: z.array(PromptPictureSchema).max(MAX_HELPER_PICTURES).optional(),
    /**
     * The area kind the prompt is written for, when the route of that kind sends the request through the assistant: the picture
     * with its painted area is the brief, so a blank `positive` and no `instruction` are allowed. `remove` runs the `remove` mode's
     * text, `edit` the `area` mode's. Absent: the call's case is worked out from the input as it always was.
     */
    areaKind: PromptAreaKindSchema.optional(),
    ...helperLoras,
    ...helperSampling,
    ...helperLanguage,
  })
  .refine((input) => input.loras === undefined || input.model !== undefined, LORAS_NEED_MODEL)
  .refine(
    (input) =>
      input.areaKind !== undefined ||
      input.positive.trim() !== '' ||
      (input.instruction ?? '').trim() !== '',
    {
      message: 'give a prompt to edit or an instruction to write one from',
      path: ['instruction'],
    },
  );
/** Input of `prompt.correct`. */
export type PromptCorrectInput = z.infer<typeof PromptCorrectInputSchema>;

/**
 * Output of `prompt.correct`: the written or edited prompt, and the negative only when the input
 * carried one. Nothing is applied by the studio; the caller puts them into its fields (or not).
 */
export const PromptCorrectionSchema = z.object({
  positive: z.string(),
  /** There only when the input had a `negative` (possibly `''`); may be `''` for a new one. */
  negative: z.string().optional(),
  /** The model's one short line on what it did, in the call's language, for the toast; absent when it wrote none. */
  note: z.string().optional(),
  /** Set when the helper was given the call's pictures (the mode's switch on) and has vision: how many it saw (none, when there was no room) of how many the call carried. */
  pictures: z.object({ seen: z.int().nonnegative(), given: z.int().positive() }).optional(),
  /** Set when the call carried pictures and the helper has no vision: the prompt was written from the text alone. */
  blind: z.literal(true).optional(),
});
/** Output of `prompt.correct`. */
export type PromptCorrection = z.infer<typeof PromptCorrectionSchema>;

/**
 * Input of `prompt.describe`: the frame whose picture the vision model reads back into the
 * prompt that would make it. Only the studio's own frames; nothing is stored on the way.
 */
export const PromptDescribeInputSchema = z
  .strictObject({
    frameId: FrameIdSchema,
    /** The caller's id for the call's queue task; see `PromptCorrectInput`. */
    taskId: LlmTaskIdSchema.optional(),
    /**
     * The project the panel works in: its workspace's set of texts is the one the description is written by (the shared set
     * when absent), as for `prompt.correct`.
     */
    projectId: ProjectIdSchema.optional(),
    ...helperLoras,
    ...helperSampling,
    ...helperLanguage,
  })
  .refine((input) => input.loras === undefined || input.model !== undefined, LORAS_NEED_MODEL);
/** Input of `prompt.describe`. */
export type PromptDescribeInput = z.infer<typeof PromptDescribeInputSchema>;

/**
 * Input of `prompt.detail`: the frame and the mask whose detail areas (its green channel) the vision model describes, one
 * area's crop at a time, in mode `detail`. Only the studio's own frames; nothing is stored on the way.
 */
export const PromptDetailInputSchema = z
  .strictObject({
    frameId: FrameIdSchema,
    /** The mask whose detail areas are read, by the same reader the submit uses. */
    mask: ImageRefSchema,
    /** The person's short brief for the areas («Задум», «fix what is broken»): what each area's prompt should aim at, where it fits the crop; absent, each crop is described as it is. */
    instruction: PromptText.optional(),
    /** The caller's id for the call's queue task; see `PromptCorrectInput`. */
    taskId: LlmTaskIdSchema.optional(),
    /** The project the panel works in: its workspace's set of texts is the one the prompts are written by, as for `prompt.describe`. */
    projectId: ProjectIdSchema.optional(),
    ...helperLoras,
    ...helperSampling,
    ...helperLanguage,
  })
  .refine((input) => input.loras === undefined || input.model !== undefined, LORAS_NEED_MODEL);
/** Input of `prompt.detail`. */
export type PromptDetailInput = z.infer<typeof PromptDetailInputSchema>;

/**
 * Output of `prompt.detail`: one entry per detail area of the mask, in the order the submit reads them, each naming its area by
 * the area's own bounds and holding the prompt written from that area's crop alone; the caller sends them back as the request's
 * `detail.areas`. `note` is the model's one short line, in the call's language, when it wrote one.
 */
export const PromptDetailSchema = z.object({
  areas: z.array(z.object({ bounds: DetailBoundsSchema, positive: z.string() })).min(1),
  note: z.string().optional(),
});
/** Output of `prompt.detail`. */
export type PromptDetail = z.infer<typeof PromptDetailSchema>;

/**
 * Output of `prompt.describe`: the prompt the model wrote from the picture, in the same form the prompt
 * helper writes, and its one short line on what it did, in the call's language, for the toast. The caller puts the
 * prompt into its field (or not); the frame's own stored prompt is never touched.
 */
export const PromptDescriptionSchema = z.object({
  positive: z.string(),
  /** The model's one short line, in the call's language; absent when it wrote none. */
  note: z.string().optional(),
});
/** Output of `prompt.describe`. */
export type PromptDescription = z.infer<typeof PromptDescriptionSchema>;

/** Input of `llm.cancel`: the queue task (`QueueStatus.llm`) to take off. */
export const LlmCancelInputSchema = z.strictObject({ id: LlmTaskIdSchema });
/** Input of `llm.cancel`. */
export type LlmCancelInput = z.infer<typeof LlmCancelInputSchema>;

/**
 * Output of `llm.cancel`. `cancelled` is false when there was nothing to take off: the task already
 * ended, is only cooling down (`releasing`), or never existed.
 */
export const LlmCancelResultSchema = z.object({ cancelled: z.boolean() });
/** Output of `llm.cancel`. */
export type LlmCancelResult = z.infer<typeof LlmCancelResultSchema>;

/** Output of `llm.models`: the model ids the configured OpenAI-compatible server lists. */
export const LlmModelsSchema = z.array(z.string().min(1));
/** Output of `llm.models`. */
export type LlmModels = z.infer<typeof LlmModelsSchema>;
