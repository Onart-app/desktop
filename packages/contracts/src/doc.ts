import { z } from 'zod';

/**
 * The path of a hub picture the studio serves: `/hub/images/<32 hex>`. Bare it is the original as
 * fetched from Hugging Face; with `?w=256|768|1600` it is the studio's own WebP preview of that long side.
 */
export const HubImagePathSchema = z.string().regex(/^\/hub\/images\/[0-9a-f]{32}$/);
/** The path of a hub picture. */
export type HubImagePath = z.infer<typeof HubImagePathSchema>;

/** The deepest a list or a quote nests in a document: what lies deeper is flattened into its parent. */
export const DOC_MAX_DEPTH = 6;

/**
 * The piece of a line in a document: text, strong, emphasis, inline code, a link (`https` only), a picture standing in
 * the text (a badge) and a line break. A picture's `src` is the https address its source gave; `thumb` is the studio's
 * path to it, set when the studio can serve it (the browser loads nothing but the studio's own paths).
 */
export const DocInlineSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('text'), text: z.string() }),
  z.object({ t: z.literal('code'), text: z.string() }),
  z.object({ t: z.literal('break') }),
  z.object({
    t: z.literal('image'),
    src: z.url(),
    alt: z.string(),
    thumb: HubImagePathSchema.optional(),
  }),
  z.object({
    t: z.literal('strong'),
    get children() {
      return z.array(DocInlineSchema);
    },
  }),
  z.object({
    t: z.literal('em'),
    get children() {
      return z.array(DocInlineSchema);
    },
  }),
  z.object({
    t: z.literal('link'),
    href: z.url(),
    get children() {
      return z.array(DocInlineSchema);
    },
  }),
]);
/** The piece of a line in a document. */
export type DocInline = z.infer<typeof DocInlineSchema>;

/** A table cell: its line, how many columns it spans (a group row spans them all) and whether it is a header cell. */
export const DocCellSchema = z.object({
  children: z.array(DocInlineSchema),
  span: z.int().min(2).max(64).optional(),
  head: z.literal(true).optional(),
});
/** A table cell. */
export type DocCell = z.infer<typeof DocCellSchema>;

/**
 * A block of a document: a heading (level 1 to 4), a paragraph, a list (ordered or not; each item holds blocks, so lists
 * nest), a table (rows of cells), a picture of its own, a code block, a quote or a rule.
 */
export const DocBlockSchema = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('heading'),
    level: z.int().min(1).max(4),
    children: z.array(DocInlineSchema),
  }),
  z.object({ t: z.literal('p'), children: z.array(DocInlineSchema) }),
  z.object({
    t: z.literal('list'),
    ordered: z.boolean(),
    get items() {
      return z.array(z.array(DocBlockSchema));
    },
  }),
  z.object({ t: z.literal('table'), rows: z.array(z.array(DocCellSchema)) }),
  z.object({
    t: z.literal('image'),
    src: z.url(),
    alt: z.string(),
    thumb: HubImagePathSchema.optional(),
  }),
  z.object({ t: z.literal('code'), text: z.string(), lang: z.string().optional() }),
  z.object({
    t: z.literal('quote'),
    get children() {
      return z.array(DocBlockSchema);
    },
  }),
  z.object({ t: z.literal('rule') }),
]);
/** A block of a document. */
export type DocBlock = z.infer<typeof DocBlockSchema>;

/**
 * A description as one normalized document of blocks, whatever its source wrote (Markdown with HTML, HTML, plain text):
 * what the page draws. It holds no script, style, event handler or non-https address; its plain text is the `readme`
 * beside it.
 */
export const DocSchema = z.array(DocBlockSchema);
/** A description as a document. */
export type Doc = z.infer<typeof DocSchema>;
