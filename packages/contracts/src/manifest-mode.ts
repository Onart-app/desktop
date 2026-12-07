import { z } from 'zod';

import { ManifestImagesSchema } from './image-input.ts';
import { LAYOUT_BOXES_MAX } from './layout-boxes.ts';

const RefsSchema = z
  .strictObject({ min: z.int().nonnegative(), max: z.int().positive() })
  .refine((refs) => refs.min <= refs.max, { message: 'Expected refs.min <= refs.max' });

/**
 * One mode and the inputs it takes. A missing key means "not taken". `strength` is the
 * default img2img strength and implies an init image; `mask` implies one too. `size` says
 * what sets the output size: the request's aspect (`aspect`, the default) or the first
 * ref (`firstRef`: Qwen-Image 2.1 edit keeps the ref's proportion). A
 * `firstRef` output has the first ref's aspect at the profile's area, snapped to the
 * grid of the mode unless the request asks a shape of its own; `firstRefSize` is that rule, for core's
 * resolver and the adapter alike. `grid` (only with `firstRef`) is the step the mode's encoder takes its area in — a fact of the
 * model's node, Qwen's is 32 — and defaults to `limits.multipleOf` (`firstRefGrid`); `areaMax` is the largest area side a request's
 * `size` may ask there, the largest profile's long side when absent. `init` is a mode whose mask is tied to the base's pixels (inpainting): the frame is the
 * init image's own width × height, exactly, and a ratio or size in the request is ignored with a warning; it needs an init.
 */
export const ManifestModeSchema = z.strictObject({
  /** Shown in the UI; the mode name when absent. */
  label: z.string().min(1).optional(),
  refs: RefsSchema.optional(),
  init: z.boolean().optional(),
  mask: z.boolean().optional(),
  /** Named picture inputs beside refs, init and mask (`control`, `style`): each takes `min`..`max` pictures; a `min` of 1 or more requires it. */
  images: ManifestImagesSchema.optional(),
  strength: z.number().min(0).max(1).optional(),
  size: z.enum(['aspect', 'firstRef', 'init']).optional(),
  grid: z.int().positive().optional(),
  areaMax: z.int().positive().optional(),
  /** `optional`: the mode's graph has no text to write (a picture is all it takes), so a request may leave the prompt empty; absent: the prompt is required. */
  prompt: z.literal('optional').optional(),
  /** The model's knobs this mode's graph has (a graph of its own may lack a node a knob sits on); absent: all of them. */
  knobs: z.array(z.string().min(1)).optional(),
  /** `false`: the mode's graph has no place for the model's LoRA chain, so a request with LoRAs is refused; absent: the `loras` block holds. */
  loras: z.literal(false).optional(),
  /** The layout boxes this mode's graph takes, at most this many; absent: it takes none. */
  boxes: z.int().min(1).max(LAYOUT_BOXES_MAX).optional(),
  /** A run showed this mode makes good pictures with the model; it decides nothing but a mark on the model's card. */
  recommended: z.literal(true).optional(),
});
/** One mode of a manifest. */
export type ManifestMode = z.infer<typeof ManifestModeSchema>;
