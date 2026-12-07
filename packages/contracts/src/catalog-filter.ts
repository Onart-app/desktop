import { z } from 'zod';

// The filter every catalog shares: each catalog declares its own fields
// (`LLM_FIELDS`, `LORA_FIELDS`, `DIFFUSION_FIELDS`), `filtersSchema(fields)` makes the strict `filters` input from them, and
// `Facet` is what a `<x>.hubFacets` / `models.catalogFacets` procedure answers so the popover can show counts.

const Count = z.int().nonnegative();

/** How many values of a multi field a facet lists; the rest are `more` (asked for whole with `all: true`). */
export const FACETS_SHOWN = 8;

/** One value of a facet and how many rows have it under the query (every other field applied). */
export const FacetValueSchema = z.object({ value: z.string().min(1), count: Count });
/** One value of a facet. */
export type FacetValue = z.infer<typeof FacetValueSchema>;

/**
 * The counts of one filter field. `values` of a `single` field are all its options in their fixed order; of a `multi`
 * field the {@link FACETS_SHOWN} commonest (by count, then value) plus any chosen value that fell outside them, and `more` is how
 * many values the list leaves out (0 when it is whole). A single option's `value` is its id, a multi value is the text itself.
 */
export const FacetSchema = z.object({
  field: z.string().min(1),
  kind: z.enum(['multi', 'single']),
  values: z.array(FacetValueSchema),
  more: Count,
});
/** The counts of one filter field. */
export type Facet = z.infer<typeof FacetSchema>;

/**
 * A filter field a catalog declares: a `multi` field holds a list of chosen values (a row passes when it has any of them; OR
 * inside, AND across fields); a `single` field holds one of its `options` (absent = the `default`).
 */
export type FilterFieldDef =
  | { readonly id: string; readonly kind: 'multi' }
  | {
      readonly id: string;
      readonly kind: 'single';
      readonly options: readonly [string, ...string[]];
      readonly default: string;
    };

/** The values of a catalog's filters: a list for a multi field, one option id for a single field; absent = not chosen. */
export type Filters = Readonly<Partial<Record<string, string | string[]>>>;

/** The most values one multi field may hold in a request (a generous cap: authors and quants number in the tens). */
const MULTI_MAX = 100;

/**
 * The strict `filters` input of a catalog over its `fields`: a key that is not a field id fails at the edge (a typo is an error,
 * not a silent no-filter), a multi field takes up to {@link MULTI_MAX} non-empty strings, a single field one of its options.
 * Every key is optional, so `{}` is "no filter" (single fields then read their defaults).
 * @throws {Error} when two fields share an id or a single field's default is not one of its options (a bug in the declaration).
 */
export function filtersSchema(fields: readonly FilterFieldDef[]): z.ZodType<Filters> {
  const shape: Record<string, z.ZodType> = {};
  for (const field of fields) {
    if (field.id in shape) {
      throw new Error(`The filter field ${field.id} is declared twice`);
    }
    if (field.kind === 'single' && !field.options.includes(field.default)) {
      throw new Error(`The default ${field.default} of ${field.id} is not one of its options`);
    }
    shape[field.id] = (
      field.kind === 'multi'
        ? z.array(z.string().min(1).max(200)).max(MULTI_MAX)
        : z.enum(field.options)
    ).optional();
  }
  return z.strictObject(shape) as unknown as z.ZodType<Filters>;
}

/**
 * The fields a facets request adds to the list input (without paging): `field` asks for ONE field's counts, and `all: true` with it
 * for every value of that field (a multi field otherwise lists {@link FACETS_SHOWN}). `all` without `field` is refused by
 * {@link allNeedsField}.
 */
export const FacetsScopeShape = {
  field: z.string().min(1).optional(),
  all: z.literal(true).optional(),
};

/** The refinement of a facets input: `all` names a field's whole list, so it needs `field`. */
export const allNeedsField = (input: { field?: string | undefined; all?: true | undefined }) =>
  input.all === undefined || input.field !== undefined;

/** The message and path of {@link allNeedsField}'s refusal. */
export const ALL_NEEDS_FIELD = { message: '`all` needs `field`', path: ['all'] };

/**
 * The ids of the «Памʼять» select every catalog has (the old switch became one select of the filter): `vram` shows the rows
 * that fit the GPU, `vram-ram` those that fit the GPU or the GPU and RAM together (the default), `all` every row. A row whose fit is
 * not known passes every option. Defined once here; a catalog's `memory` field lists these and core's `memoryField` judges them.
 */
export const MEMORY_FILTER_IDS = ['vram', 'vram-ram', 'all'] as const;
/** An id of the «Памʼять» select. */
export type MemoryFilterId = (typeof MEMORY_FILTER_IDS)[number];
/** The «Памʼять» select starts here: green and yellow rows. */
export const MEMORY_FILTER_DEFAULT: MemoryFilterId = 'vram-ram';

/**
 * The size classes of a model in billions of parameters, contiguous and in order: under 2.5B, 5B, 10B, 16B and 40B, and
 * 40B or more. They are the values of a catalog's `size` field; core's `sizeClass(billions)` picks one.
 */
export const SIZE_CLASSES = ['<2.5B', '<5B', '<10B', '<16B', '<40B', '40B+'] as const;
/** A size class. */
export type SizeClass = (typeof SIZE_CLASSES)[number];
