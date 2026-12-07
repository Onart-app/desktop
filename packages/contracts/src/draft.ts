import { z } from 'zod';

import { AssetIdSchema, FrameIdSchema, WorkspaceIdSchema } from './ids.ts';
import { ImageInputNameSchema } from './image-input.ts';
import { KnobValuesSchema } from './knob.ts';
import { LAYOUT_BOXES_MAX, LayoutBoxSchema } from './layout-boxes.ts';
import { MAX_REQUEST_SIZE } from './request.ts';

/** The longest text one field of a stored draft holds (the prompt, the negative, the style, the idea); a longer one is refused. */
export const DRAFT_TEXT_MAX = 100_000;

const DraftText = z.string().max(DRAFT_TEXT_MAX);

/**
 * The parameters panel as the studio keeps it for a workspace: the fields of the panel and the gallery frames among the
 * references (an imported file's picture cannot come back). `refs` holds the ids in order and the first is the base of an edit
 * when `base` is set; a store caps the list at the largest `refs.max` any model takes.
 */
export const DraftSchema = z.strictObject({
  modelId: z.string().nullable(),
  profileKey: z.string().nullable(),
  prompt: DraftText,
  negative: DraftText,
  negativeOn: z.boolean(),
  style: DraftText,
  /** The «Задум»: what is told to the assistant. Not part of any request. */
  idea: DraftText,
  transparent: z.boolean(),
  loras: z.array(z.strictObject({ name: z.string().min(1), strength: z.number() })),
  aspect: z.string(),
  size: z
    .strictObject({
      width: z.int().positive().max(MAX_REQUEST_SIZE),
      height: z.int().positive().max(MAX_REQUEST_SIZE),
    })
    .nullable(),
  sizeLocked: z.boolean(),
  sizeRatio: z.number().nullable(),
  sizeBase: z.number().nullable(),
  /** The base the ratio tiles keep: the long side the sliders set (true), or the profile's area (false). */
  sizeLong: z.boolean(),
  count: z.int().nonnegative(),
  steps: z.number(),
  cfg: z.number(),
  sampler: z.string().nullable(),
  scheduler: z.string().nullable(),
  /** The model's own knobs the panel departs on; a model switch clears them. A draft stored before has none. */
  params: KnobValuesSchema.optional(),
  seed: z.string(),
  seedFixed: z.boolean(),
  refs: z.array(FrameIdSchema),
  base: z.boolean(),
  /** The pictures of the model's named inputs, by name (frames only, as `refs`: an imported file's picture cannot come back). A draft stored before has none. */
  images: z.record(ImageInputNameSchema, z.array(FrameIdSchema)).optional(),
  /** The base is the start image of an image-to-image frame, where the model also edits from a base. A draft stored before it has none. */
  startImage: z.boolean().optional(),
  /** «Сила зміни» the panel moved off the mode's own; null: the mode's own. A draft stored before it has none. */
  strength: z.number().min(0).max(1).nullable().optional(),
  /** In an edit a ratio tile was pressed (until then the sliders show the base's own shape). */
  ratioPicked: z.boolean(),
  /**
   * The area painted on the base («Правити ділянку»): the uploaded mask file and the base's size, and how many remove areas it holds (its
   * blue channel; absent: none); null: none. A draft stored before it has none.
   */
  mask: z
    .strictObject({
      id: AssetIdSchema,
      width: z.int().positive(),
      height: z.int().positive(),
      remove: z.strictObject({ areas: z.int().positive() }).optional(),
    })
    .nullable(),
  /**
   * The layout boxes drawn on the base («Рамки»), kept only with the base they were drawn on, as `mask`; an empty list: none (a write
   * always gives the list, so a stored one is replaced, never left over). A draft stored before it has none.
   */
  boxes: z.array(LayoutBoxSchema).max(LAYOUT_BOXES_MAX).optional(),
});
/** The parameters panel as the studio keeps it. */
export type Draft = z.infer<typeof DraftSchema>;

/** Some fields of a draft: what `draft.set` takes (each field given replaces the stored one) and what a draft written in part answers. */
export const DraftPatchSchema = DraftSchema.partial();
/** Some fields of a draft. */
export type DraftPatch = z.infer<typeof DraftPatchSchema>;

/** Input of `draft.get`. */
export const DraftGetInputSchema = z.strictObject({ workspaceId: WorkspaceIdSchema });
/** Input of `draft.get`. */
export type DraftGetInput = z.infer<typeof DraftGetInputSchema>;

/** Input of `draft.set`: the fields to put into the workspace's draft. */
export const DraftSetInputSchema = z.strictObject({
  workspaceId: WorkspaceIdSchema,
  draft: DraftPatchSchema,
});
/** Input of `draft.set`. */
export type DraftSetInput = z.infer<typeof DraftSetInputSchema>;
