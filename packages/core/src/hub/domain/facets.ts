// The filter and the counts of a catalog like a web shop: ONE semantics for
// «LoRA» and «Дифузія», which count in memory with these functions; the «LLM» index answers the same query in SQL and a parity test
// compares the two. Pure; `paging.ts` beside it supplies the fold of the narrowing text.

import {
  FACETS_SHOWN,
  HUB_ADULT_MODES,
  MEMORY_FILTER_DEFAULT,
  MEMORY_FILTER_IDS,
  SIZE_CLASSES,
} from '@onart/contracts';

import { foldText } from './paging.ts';

import type {
  Facet,
  FacetValue,
  Filters,
  FitTier,
  HubAdultMode,
  MemoryFilterId,
  SizeClass,
} from '@onart/contracts';

/** A field whose chosen values are a list: a row passes when it has ANY of them (OR inside the field). */
export interface MultiField<Row> {
  readonly id: string;
  readonly kind: 'multi';
  /** The values the row has for this field (a repo's quants, say); a row with several counts once under each. */
  values(row: Row): readonly string[];
}

/** One choice of a single field and the test a row must pass when it is chosen. */
export interface SingleOption<Row> {
  readonly id: string;
  test(row: Row): boolean;
}

/** A field whose one chosen option decides: the rows that pass its test (absent in the filters = the `default` option). */
export interface SingleField<Row> {
  readonly id: string;
  readonly kind: 'single';
  /** In display order. */
  readonly options: readonly SingleOption<Row>[];
  /** The id of the option used while the filters do not name one. */
  readonly default: string;
}

/** A filter field over rows of one catalog; its ids, kinds, options and defaults mirror the catalog's contract list (`*_FIELDS`). */
export type FacetField<Row> = MultiField<Row> | SingleField<Row>;

/** What a catalog is asked: the chosen `filters` and the `narrow` text that `text(row)` (what the row is called) must hold. */
export interface FacetQuery<Row> {
  readonly filters: Filters;
  readonly narrow: string;
  /** The words the narrowing is compared with: the row's name, owner and so on. */
  readonly text: (row: Row) => string;
}

/** The chosen values of a multi field; a lone string is read as a list of one, and an absent key as none. */
function chosenOf(value: string | string[] | undefined): readonly string[] {
  if (value === undefined) {
    return [];
  }
  return typeof value === 'string' ? [value] : value;
}

/** The option of a single field the filters pick: the named one, else (or for an unknown id) the default. */
function optionOf<Row>(
  field: SingleField<Row>,
  value: string | string[] | undefined,
): SingleOption<Row> | undefined {
  const wanted = typeof value === 'string' ? value : field.default;
  return (
    field.options.find((option) => option.id === wanted) ??
    field.options.find((option) => option.id === field.default)
  );
}

/** Whether the row passes one field under the filters. */
function passes<Row>(row: Row, field: FacetField<Row>, filters: Filters): boolean {
  const value = filters[field.id];
  if (field.kind === 'multi') {
    const chosen = chosenOf(value);
    return chosen.length === 0 || field.values(row).some((have) => chosen.includes(have));
  }
  return optionOf(field, value)?.test(row) ?? true;
}

/**
 * Whether the row passes every field under `filters` (AND across fields; OR inside a multi field; a single field passes the rows
 * its chosen or default option accepts). `except` names a field to leave out, which is how a facet counts: the rows that match
 * every OTHER field. Pure.
 */
export function matchFilters<Row>(
  row: Row,
  filters: Filters,
  fields: readonly FacetField<Row>[],
  except?: string,
): boolean {
  return fields.every((field) => field.id === except || passes(row, field, filters));
}

/** Whether `haystack` holds the `narrow` text, both folded (accents, case and punctuation dropped); an empty `narrow` matches all. */
export function matchesNarrow(haystack: string, narrow: string): boolean {
  const needle = foldText(narrow);
  return needle === '' || foldText(haystack).includes(needle);
}

/**
 * How many rows the filters keep out of those the `narrow` text lets through: `shown` is the count that passed both. It is what
 * a page says it hides («31 з 36»), so the user sees that a default filter is at work.
 */
export function hiddenCount<Row>(
  rows: readonly Row[],
  text: (row: Row) => string,
  narrow: string,
  shown: number,
): number {
  return rows.filter((row) => matchesNarrow(text(row), narrow)).length - shown;
}

/** How many rows have each value of a multi field, a row counted once per value. */
function tally<Row>(rows: readonly Row[], field: MultiField<Row>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const value of new Set(field.values(row))) {
      if (value !== '') {
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    }
  }
  return counts;
}

/** The commonest values first, ties by value; a stable order for a popover. */
const byCountThenValue = (a: FacetValue, b: FacetValue): number =>
  b.count - a.count || a.value.localeCompare(b.value, 'en');

/**
 * The facet of a multi field: every value the matching rows have with its count, plus each chosen value (with 0 when no row has it
 * any more, so the user can unchoose it). Without `whole` the list is the {@link FACETS_SHOWN} commonest plus any chosen value that
 * fell outside them; `more` counts the values left out.
 */
function multiFacet<Row>(
  field: MultiField<Row>,
  rows: readonly Row[],
  chosen: readonly string[],
  whole: boolean,
): Facet {
  const counts = tally(rows, field);
  for (const value of chosen) {
    counts.set(value, counts.get(value) ?? 0);
  }
  const all = [...counts].map(([value, count]) => ({ value, count })).toSorted(byCountThenValue);
  const shown = whole
    ? all
    : [
        ...all.slice(0, FACETS_SHOWN),
        ...all.slice(FACETS_SHOWN).filter((entry) => chosen.includes(entry.value)),
      ];
  return { field: field.id, kind: 'multi', values: shown, more: all.length - shown.length };
}

/** The facet of a single field: each option in its order with the rows that pass its own test. */
function singleFacet<Row>(field: SingleField<Row>, rows: readonly Row[]): Facet {
  return {
    field: field.id,
    kind: 'single',
    values: field.options.map((option) => ({
      value: option.id,
      count: rows.filter((row) => option.test(row)).length,
    })),
    more: 0,
  };
}

/** Which facets to answer: all of them, or only the one named `field`; `all` lists every value of a multi field (otherwise {@link FACETS_SHOWN}). */
export interface FacetScope {
  readonly field?: string | undefined;
  readonly all?: boolean | undefined;
}

/**
 * The counts the filter popover shows, one {@link Facet} per field in the field order: for each field, the rows that match the
 * `narrow` text (`text(row)` folded) and EVERY OTHER field's selection, grouped by the row's values for that field (a single field
 * lists all its options, each counted by its own test). With `scope.field` only that field is answered, and with `scope.all` every value of it. Pure; the
 * input is not changed. «LoRA» (a few thousand rows per base) and «Дифузія» (about twenty) call it in memory.
 */
export function countFacets<Row>(
  rows: readonly Row[],
  query: FacetQuery<Row>,
  fields: readonly FacetField<Row>[],
  scope: FacetScope = {},
): Facet[] {
  const narrowed = rows.filter((row) => matchesNarrow(query.text(row), query.narrow));
  return fields
    .filter((field) => scope.field === undefined || field.id === scope.field)
    .map((field) => {
      const others = narrowed.filter((row) => matchFilters(row, query.filters, fields, field.id));
      return field.kind === 'multi'
        ? multiFacet(field, others, chosenOf(query.filters[field.id]), scope.all === true)
        : singleFacet(field, others);
    });
}

/**
 * The «Памʼять» field every catalog shares: `vram` passes the rows that fit the GPU (`full`), `vram-ram` those that
 * fit the GPU or the GPU and RAM together (`full`, `partial`; the default), `all` every row. A row whose fit is `unknown` passes every
 * option, so a missing GPU reading filters nothing. `fitOf` reads the row's fit tier.
 */
export function memoryField<Row>(fitOf: (row: Row) => FitTier): SingleField<Row> {
  const within = (tiers: readonly FitTier[]) => (row: Row) => {
    const tier = fitOf(row);
    return tier === 'unknown' || tiers.includes(tier);
  };
  const tests: Record<MemoryFilterId, (row: Row) => boolean> = {
    vram: within(['full']),
    'vram-ram': within(['full', 'partial']),
    all: () => true,
  };
  return {
    id: 'memory',
    kind: 'single',
    options: MEMORY_FILTER_IDS.map((id) => ({ id, test: tests[id] })),
    default: MEMORY_FILTER_DEFAULT,
  };
}

/** The upper bound (exclusive) of each size class but the last, in billions of parameters. */
const CLASS_BOUNDS = [2.5, 5, 10, 16, 40] as const;

/**
 * The size class of a model of `billions` parameters: under 2.5B, 5B, 10B, 16B, 40B, or 40B and over (contiguous: a bound belongs to
 * the class above it). One function for every catalog. Not a number (NaN) or negative counts as the smallest class.
 */
export function sizeClass(billions: number): SizeClass {
  const at = CLASS_BOUNDS.findIndex((bound) => !(billions >= bound));
  return SIZE_CLASSES[at === -1 ? CLASS_BOUNDS.length : at] ?? SIZE_CLASSES[0];
}

/**
 * The parameter count in billions that a size label starts with: `12B` → 12, `1.5B` → 1.5, `600M` → 0.6, `30B-A3B` → 30;
 * `undefined` for a label with no number and unit (`Large`). The comma of `2,5B` is a decimal point.
 */
export function billionsOf(label: string | undefined): number | undefined {
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*([BbMm])/.exec(label ?? '');
  if (match?.[1] === undefined || match[2] === undefined) {
    return undefined;
  }
  const value = Number(match[1].replace(',', '.'));
  return match[2].toUpperCase() === 'M' ? value / 1000 : value;
}

/**
 * The «18+» field of «LoRA» (the field keeps this shared name): `hide` passes the rows the community did not mark, `show` every row, `only` the marked
 * ones alone. `nsfwOf` reads the row's mark; `defaultMode` is the option used while the filters name none (`show` for «LoRA»).
 */
export function adultField<Row>(
  nsfwOf: (row: Row) => boolean,
  defaultMode: HubAdultMode,
): SingleField<Row> {
  const tests: Record<HubAdultMode, (row: Row) => boolean> = {
    hide: (row) => !nsfwOf(row),
    show: () => true,
    only: nsfwOf,
  };
  return {
    id: 'adult',
    kind: 'single',
    options: HUB_ADULT_MODES.map((id) => ({ id, test: tests[id] })),
    default: defaultMode,
  };
}
