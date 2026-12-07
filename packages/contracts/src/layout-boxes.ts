import { z } from 'zod';

/** The most layout boxes one request may carry (a mode's own `boxes` limit may be lower). */
export const LAYOUT_BOXES_MAX = 16;

/** The most characters a box's words may hold. */
export const LAYOUT_BOX_WORDS_MAX = 200;

/** What a layout box holds: an exact text to write in it, or an object its words describe. */
export const LAYOUT_BOX_KINDS = ['text', 'object'] as const;
/** What a layout box holds. */
export type LayoutBoxKind = (typeof LAYOUT_BOX_KINDS)[number];

const clampUnit = (value: number): number => Math.min(1, Math.max(0, value));

/** A box laid inside the frame: its corners clamped to 0..1, so a box drawn past an edge keeps only its part on the frame. */
const insideFrame = <Box extends { x: number; y: number; w: number; h: number }>(box: Box): Box => {
  const x = clampUnit(box.x);
  const y = clampUnit(box.y);
  return { ...box, x, y, w: clampUnit(box.x + box.w) - x, h: clampUnit(box.y + box.h) - y };
};

/**
 * One layout box: a rectangle of the frame as fractions of its width and height (`x`, `y` its top left corner), clamped to the
 * frame; `kind` says what it holds, `words` are the exact text of a text box or the description of an object box, and `colour` is
 * an optional `#rrggbb` the thing in it takes. A box with no area left on the frame is refused.
 */
export const LayoutBoxSchema = z
  .strictObject({
    x: z.number(),
    y: z.number(),
    w: z.number().positive(),
    h: z.number().positive(),
    kind: z.enum(LAYOUT_BOX_KINDS),
    words: z.string().trim().min(1).max(LAYOUT_BOX_WORDS_MAX),
    colour: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .optional(),
  })
  .transform(insideFrame)
  .refine((box) => box.w > 0 && box.h > 0, { message: 'The box lies outside the frame' });
/**
 * The box as it is typed, before it is laid inside the frame: the schema a JSON Schema can describe (a tool's input). Parse with
 * {@link LayoutBoxSchema}.
 */
export const LayoutBoxInputSchema = LayoutBoxSchema.in;
/** One layout box of a request. */
export type LayoutBox = z.output<typeof LayoutBoxSchema>;

/**
 * The layout boxes of a request, in the order drawn: each thing goes where its box stands. Only a mode whose manifest names a
 * `boxes` limit takes them.
 */
export const LayoutBoxesSchema = z.array(LayoutBoxSchema).min(1).max(LAYOUT_BOXES_MAX);
/** The layout boxes of a request. */
export type LayoutBoxes = z.output<typeof LayoutBoxesSchema>;
