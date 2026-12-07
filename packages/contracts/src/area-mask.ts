import { z } from 'zod';

/**
 * The kinds of area a painted mask holds, in the order the area tool offers them. One mask file carries all three, each in a colour
 * channel of its own: the one owner of that map, read by the graph recipes, the box reader and every door that paints or reads a
 * mask. A pixel belongs to one kind: a remove pixel is (0, 0, a), an edit pixel (a, 0, 0), a detail pixel (0, a, 0). A file whose
 * areas are all edit areas stays the plain white file (red, green and blue alike), so blue counts as remove only where red and
 * green are both under `AREA_MIN`, and green counts as detail only where blue is under `AREA_MIN`.
 */
export const AREA_KINDS = ['remove', 'edit', 'detail'] as const;
/**
 * A kind of painted area: `remove` takes what the area shows away and continues the background, `edit` (the fix kind) redraws the
 * area from the request's text or its kind's default, `detail` redraws it at full size and blends it back.
 */
export type AreaKind = (typeof AREA_KINDS)[number];

/** The colour channels a mask holds areas in. */
export type AreaChannel = 'red' | 'green' | 'blue';

/** The channel each kind is painted in: red is repaint (the studio's one convention), green is detail, blue is remove. */
export const AREA_CHANNELS: Readonly<Record<AreaKind, AreaChannel>> = {
  remove: 'blue',
  edit: 'red',
  detail: 'green',
};

/**
 * Remove areas on a request: the mask's blue areas are taken away and the background continued through them, in a pass of their
 * own before the area edit. The studio finds them in the mask itself; this names their text and asks that the mask hold some.
 * `prompt` is their text; absent, it is the remove kind's default text (the prompts settings), never the request's `prompt`: that
 * text is the edit areas' and may name the very things the remove areas take away.
 */
export const RemoveRequestSchema = z.strictObject({
  prompt: z.string().min(1).optional(),
});
/** Remove areas on a request. */
export type RemoveRequest = z.infer<typeof RemoveRequestSchema>;

/**
 * The remove pass of a job: the text the blue areas are redrawn from, and whether the mask also holds edit (red) areas that run
 * after it. With none the remove pass is the whole job. In the frame key.
 */
export const ResolvedRemoveSchema = z.object({
  prompt: z.string().min(1),
  fix: z.boolean(),
});
/** The remove pass of a job. */
export type ResolvedRemove = z.infer<typeof ResolvedRemoveSchema>;

/** The lowest value of a channel that counts as painted; anything lower is kept. */
export const AREA_MIN = 128;

/**
 * The feather: `ImageBlur`'s radius (its limit is 31) and sigma over the grown mask. The node lays its kernel on −1..1 across
 * the radius, so sigma is in half-widths, not pixels: 8 makes a near-flat ramp `MASK_BLUR_RADIUS` px wide on each side. A sigma is
 * a `MASK_BLUR_SIGMA_PART`th of its radius, and an area's radius never passes `MASK_BLUR_RADIUS`.
 */
export const MASK_BLUR_RADIUS = 24;
/** A feather's sigma is its radius over this. */
export const MASK_BLUR_SIGMA_PART = 3;

/** An area's feather: its short side times this, at least `FEATHER_MIN` px (the most is `MASK_BLUR_RADIUS`). */
const FEATHER_PART = 0.08;
const FEATHER_MIN = 2;

/** The feather's radius for an area whose short side is `side` px: the one rule of the edit, remove and detail areas. */
export const featherRadius = (side: number): number =>
  Math.min(MASK_BLUR_RADIUS, Math.max(FEATHER_MIN, Math.round(side * FEATHER_PART)));

/** The blur's sigma for a feather of `radius` px. */
export const featherSigma = (radius: number): number =>
  Math.round((radius / MASK_BLUR_SIGMA_PART) * 10) / 10;

/**
 * The feather of the edit and remove passes where the smallest painted area of the kind is small: the radius `featherRadius` gives,
 * set only below `MASK_BLUR_RADIUS`. A kind with none takes `MASK_BLUR_RADIUS`, so a job of large areas is the job it was. In the
 * frame key.
 */
export const ResolvedFeatherSchema = z.object({
  edit: z.int().min(FEATHER_MIN).lt(MASK_BLUR_RADIUS).optional(),
  remove: z.int().min(FEATHER_MIN).lt(MASK_BLUR_RADIUS).optional(),
});
/** The feather of the edit and remove passes of a job. */
export type ResolvedFeather = z.infer<typeof ResolvedFeatherSchema>;

/**
 * What the strength of a detail pass may be, and what it is when the request names none: `default`, or `small` for an area whose own
 * short side is under {@link DETAIL_SMALL_SIDE} (a small subject must move further from its blurred crop to come out sharp).
 */
export const DETAIL_STRENGTH = { min: 0.2, max: 0.8, default: 0.5, small: 0.65 } as const;

/** The least a detail box is grown on each side, in px: a small area still gets the context a redraw needs. */
export const DETAIL_MARGIN_MIN = 16;

/** An area whose own short side is under this many px runs at `DETAIL_STRENGTH.small` when the request names no strength. */
export const DETAIL_SMALL_SIDE = 64;

/** A rectangle in the frame's pixels: a painted area's own bounds, or the box it is cut by. */
export const DetailBoundsSchema = z.object({
  x: z.int().nonnegative(),
  y: z.int().nonnegative(),
  width: z.int().positive(),
  height: z.int().positive(),
});
/** A rectangle in the frame's pixels. */
export type DetailBounds = z.infer<typeof DetailBoundsSchema>;

/** The most areas one detail request may give a text of their own. */
export const DETAIL_AREA_PROMPTS_MAX = 64;

/**
 * One area's own text: `bounds` are the painted area's own bounds (before the margin), as `prompt.detail` answers them, and name
 * the area exactly; `prompt` is what that area shows.
 */
export const DetailAreaPromptSchema = z.strictObject({
  bounds: DetailBoundsSchema,
  prompt: z.string().min(1),
});
/** One area's own text. */
export type DetailAreaPrompt = z.infer<typeof DetailAreaPromptSchema>;

/**
 * Detail areas on a request: the mask's green areas are redrawn at the model's full working size and blended back. The mask is the
 * request's `mask`; the init image is the picture they are cut from. `strength` is how far each area moves from its own pixels.
 * An area is redrawn from its own entry of `areas` (matched by its own bounds), else from `prompt`, else from the detail kind's
 * default text (the prompts settings), never from the frame's own prompt, which would carry the frame's content into the crop.
 */
export const DetailRequestSchema = z.strictObject({
  strength: z.number().min(DETAIL_STRENGTH.min).max(DETAIL_STRENGTH.max).optional(),
  /** One text for every area that has no entry of its own in `areas`. */
  prompt: z.string().min(1).optional(),
  /** A text per area, each naming its area by the area's own bounds; an entry that names no area is refused. */
  areas: z.array(DetailAreaPromptSchema).min(1).max(DETAIL_AREA_PROMPTS_MAX).optional(),
});
/** Detail areas on a request. */
export type DetailRequest = z.infer<typeof DetailRequestSchema>;

/**
 * One detail area's box in the frame's pixels: the area's bounds grown by its margin and clamped to the frame, and `bounds`, the
 * painted area's own box before it is grown (its short side sets the feather). A job stored before `bounds` existed has none: the
 * feather then reads the grown box. `prompt` is the text the area is redrawn from (its own entry, else the request's detail
 * `prompt`); absent, the area shares the frame's conditioning. `strength` is the area's own, set only for a small area of a request that
 * named none (`DETAIL_STRENGTH.small`); absent, the area takes the detail pass's.
 */
export const DetailBoxSchema = DetailBoundsSchema.extend({
  bounds: DetailBoundsSchema.optional(),
  prompt: z.string().min(1).optional(),
  strength: z.number().min(DETAIL_STRENGTH.min).max(DETAIL_STRENGTH.max).optional(),
});
/** One detail area's box in the frame's pixels. */
export type DetailBox = z.infer<typeof DetailBoxSchema>;

/**
 * The detail pass of a job: its strength and the box of each area, in the order they are redrawn. `alone` is set when the job's mask
 * holds detail areas and no edit or remove area, in a mode that repaints a masked area: no edit pass runs and the pass starts on the
 * init's pixels. Absent otherwise. In the frame key.
 */
export const ResolvedDetailSchema = z.object({
  strength: z.number().min(DETAIL_STRENGTH.min).max(DETAIL_STRENGTH.max),
  boxes: z.array(DetailBoxSchema).min(1),
  alone: z.literal(true).optional(),
});
/** The detail pass of a job. */
export type ResolvedDetail = z.infer<typeof ResolvedDetailSchema>;
