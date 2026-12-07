import { LOCAL_MAKER, PROVIDERS } from '@onart/contracts';
import { uk } from '@onart/i18n';

import { w } from '../i18n/index.ts';
import { liveWords } from './live-words.ts';

import type { Facet, FilterFieldDef, Filters, Provider } from '@onart/contracts';

const words = () => w().web.shared.lib.catalogQuery;

/**
 * What a catalog's widget says about one of its filter fields beside the contract's `FilterFieldDef` (id, kind, options, default):
 * the words, since no kit file knows a catalog.
 */
export type CatalogField = FilterFieldDef & {
  /** The field's name in the popover and its tag: «Розробник». */
  readonly label: string;
  /** The words of values by id or text («vram-ram» → «VRAM і RAM», «outputs» → …); a value without one reads as itself. */
  readonly words?: Readonly<Record<string, string>> | undefined;
  /**
   * A single field only: the option the catalog opens at («Без 18+» of the LoRA's 18+). A field at its rest is no tag and lights no dot; the tag of a single
   * field shows while its value is not this, and a tag's × and «Скинути» set it. Absent: the field's `default`.
   */
  readonly rest?: string | undefined;
  /** A multi field only: the order its values are listed in (the size classes, small to big), values it does not name last. */
  readonly order?: readonly string[] | undefined;
};

/** The id of the provider field: the source is chosen only by the head's own icon (a menu of its own): never a filter field, a tag, the filter's dot or part of «Скинути». */
export const PROVIDER_FIELD = 'provider';

/** One tag under the search: a field that filters now. */
export interface FilterTag {
  /** The field's id: what the tag's × clears. */
  readonly field: string;
  /** «Розробник: Qwen», «Квант: Q4_K_M, Q5_K_M», «Квант: 3». */
  readonly text: string;
  /** The whole list of values when the tag counts them instead of naming them. */
  readonly hint?: string;
}

/** A tag names at most this many values; more read as their count with the list in the tooltip. */
const TAG_NAMED_MAX = 2;

/** The words of the «Памʼять» select every catalog with a memory fit shares (ids from contracts' `MEMORY_FILTER_IDS`). */
export const MEMORY_WORDS: Readonly<Record<string, string>> = liveWords(() => words().memory);

/** The words of the «18+» select of «LoRA» (contracts' `HUB_ADULT_MODES`); «З 18+» filters nothing, so a rest at «Без 18+» has its tag. */
export const ADULT_WORDS: Readonly<Record<string, string>> = liveWords(() => words().adult);

/**
 * The words of the five licence ids of a diffusion model (`license.commercial`): what the weights allow. `outputs`
 * says the pictures may be sold while the weights may not.
 */
export const LICENSE_WORDS: Readonly<Record<string, string>> = liveWords(() => words().licenses);

/** The words of the size classes (contracts' `SIZE_CLASSES`, in the same order). */
export const SIZE_WORDS: Readonly<Record<string, string>> = liveWords(() => words().sizes);

/** The word of a field's value: its entry in `words`, else the value itself. */
export function wordOf(field: CatalogField, value: string): string {
  return field.words?.[value] ?? value;
}

/** The option a single field opens at (the `rest`, else the `default`); undefined for a multi field. */
function restOf(field: CatalogField): string | undefined {
  return field.kind === 'single' ? (field.rest ?? field.default) : undefined;
}

/** The values a field holds in `filters`: a multi field's list (maybe empty), a single field's option (the default when absent). */
export function chosenOf(field: CatalogField, filters: Filters): readonly string[] {
  const value = filters[field.id];
  if (field.kind === 'multi') {
    return Array.isArray(value) ? value : [];
  }
  return [typeof value === 'string' ? value : field.default];
}

/** Whether a field was changed from how the catalog opens: a multi field with a value, a single field away from its rest. */
export function isActive(field: CatalogField, filters: Filters): boolean {
  return field.kind === 'multi'
    ? chosenOf(field, filters).length > 0
    : chosenOf(field, filters)[0] !== restOf(field);
}

/** Whether any field but the source was changed from how the catalog opens, so a tag shows (the filter button's dot): never lit while the row of tags is empty. */
export function isFiltering(fields: readonly CatalogField[], filters: Filters): boolean {
  return fields.some((field) => field.id !== PROVIDER_FIELD && isActive(field, filters));
}

/** How many fields cut the list now, the source included: what the empty state judges by (a tag is only the fields but the source). */
export function cutCount(fields: readonly CatalogField[], filters: Filters): number {
  return fields.filter((field) => isActive(field, filters)).length;
}

/** `filters` with one field set; a multi field with no value and a single field at its default leave no key, so `{}` stays "no filter". */
export function setFilter(
  fields: readonly CatalogField[],
  filters: Filters,
  id: string,
  value: readonly string[] | string,
): Filters {
  const field = fields.find((one) => one.id === id);
  if (field === undefined) {
    return filters;
  }
  const rest: Filters = Object.fromEntries(Object.entries(filters).filter(([key]) => key !== id));
  if (field.kind === 'multi') {
    const list = Array.isArray(value) ? [...new Set(value)] : [];
    return list.length === 0 ? rest : { ...rest, [id]: list };
  }
  return typeof value === 'string' && value !== field.default ? { ...rest, [id]: value } : rest;
}

/** `filters` with one value of a multi field added or taken away (a single field takes the value as its option). */
export function toggleValue(
  fields: readonly CatalogField[],
  filters: Filters,
  id: string,
  value: string,
): Filters {
  const field = fields.find((one) => one.id === id);
  if (field === undefined) {
    return filters;
  }
  if (field.kind === 'single') {
    return setFilter(fields, filters, id, value);
  }
  const held = chosenOf(field, filters);
  return setFilter(
    fields,
    filters,
    id,
    held.includes(value) ? held.filter((one) => one !== value) : [...held, value],
  );
}

/** `filters` with one field back at its rest: a tag's ×. */
export function clearFilter(
  fields: readonly CatalogField[],
  filters: Filters,
  id: string,
): Filters {
  const field = fields.find((one) => one.id === id);
  return field === undefined ? filters : setFilter(fields, filters, id, restOf(field) ?? []);
}

/** `filters` with every field but the source back at its rest: «Скинути» (the head's icon owns the source). */
export function resetFilters(fields: readonly CatalogField[], filters: Filters): Filters {
  return fields.reduce(
    (now, field) => (field.id === PROVIDER_FIELD ? now : clearFilter(fields, now, field.id)),
    filters,
  );
}

/** The tags under the search, in the field order: one per field but the source changed from how the catalog opens. */
export function filterTags(fields: readonly CatalogField[], filters: Filters): FilterTag[] {
  const tags: FilterTag[] = [];
  for (const field of fields) {
    if (field.id === PROVIDER_FIELD || !isActive(field, filters)) {
      continue;
    }
    const words = chosenOf(field, filters).map((value) => wordOf(field, value));
    if (words.length > TAG_NAMED_MAX) {
      tags.push({
        field: field.id,
        text: `${field.label}: ${String(words.length)}`,
        hint: words.join(', '),
      });
    } else {
      tags.push({ field: field.id, text: `${field.label}: ${words.join(', ')}` });
    }
  }
  return tags;
}

/** The id of the maker field (`catalog.maker`), whose saved values a filter may hold from before an id named the own files. */
const MAKER_FIELD = 'maker';

/**
 * A maker value as a saved filter holds it: the own files were once filtered by their card's Ukrainian word, which reads now as their id
 * (`LOCAL_MAKER`), so a filter saved then keeps its rows.
 */
const savedMaker = (value: string): string =>
  value === uk.web.shared.lib.catalogQuery.localProvider ? LOCAL_MAKER : value;

/**
 * `filters` as stored text may have left them (a saved key, `onart.diffusion.filters`): ids the catalog does not declare are dropped,
 * so are values of the wrong kind, options a single field does not have and sources the studio no longer knows (a saved one that is gone would
 * cut the list to nothing), and a single field at its default leaves no key.
 */
export function readFilters(fields: readonly CatalogField[], raw: unknown): Filters {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {};
  }
  let filters: Filters = {};
  for (const field of fields) {
    const value: unknown = (raw as Record<string, unknown>)[field.id];
    if (field.kind === 'multi' && Array.isArray(value)) {
      const list = value.filter(
        (one): one is string =>
          typeof one === 'string' &&
          one.length > 0 &&
          (field.id !== PROVIDER_FIELD || (PROVIDERS as readonly string[]).includes(one)),
      );
      const read = field.id === MAKER_FIELD ? [...new Set(list.map(savedMaker))] : list;
      filters = setFilter(fields, filters, field.id, read);
    } else if (
      field.kind === 'single' &&
      typeof value === 'string' &&
      field.options.includes(value)
    ) {
      filters = setFilter(fields, filters, field.id, value);
    }
  }
  return filters;
}

/** How many values of a field must have rows for the field to offer a choice. */
const CHOICE_FROM = 2;

/**
 * The fields the filter offers: a field is drawn only while two or more of its values have rows under the query, or it holds a chosen value
 * (a single field: one away from its rest). The provider field is never one: the head's icon owns that choice. A field the counts do not list (or all of them before any have arrived) is drawn: nothing says it has no choice. An empty
 * result means the head draws no filter button.
 */
export function offeredFields(
  fields: readonly CatalogField[],
  facets: readonly Facet[],
  filters: Filters,
): CatalogField[] {
  return fields.filter((field) => {
    if (field.id === PROVIDER_FIELD) {
      return false;
    }
    const facet = facets.find((one) => one.field === field.id);
    return (
      facet === undefined ||
      isActive(field, filters) ||
      facet.more > 0 ||
      facet.values.filter((one) => one.count > 0).length >= CHOICE_FROM
    );
  });
}

/** One value row of the popover: the value, its count (null before the counts arrive) and whether it is chosen. */
export interface FacetRow {
  readonly value: string;
  readonly word: string;
  readonly count: number | null;
  readonly chosen: boolean;
}

/**
 * The rows of one field's value list: the facet's values (a multi field's in the field's `order`, else from the largest count down, equal counts by name),
 * a chosen value the facet does not list added with a zero count (or no count before the facet arrives), and a multi value with a
 * zero count that nobody chose left out. A single field lists all its options, a zero count dimmed by the caller.
 */
export function facetRows(
  field: CatalogField,
  facet: Facet | undefined,
  filters: Filters,
): FacetRow[] {
  const chosen = chosenOf(field, filters);
  const listed = facet?.values ?? [];
  const rows: FacetRow[] = listed
    .filter((one) => field.kind === 'single' || one.count > 0 || chosen.includes(one.value))
    .map((one) => ({
      value: one.value,
      word: wordOf(field, one.value),
      count: one.count,
      chosen: chosen.includes(one.value),
    }));
  if (field.kind === 'single') {
    return rows;
  }
  for (const value of chosen) {
    if (!rows.some((row) => row.value === value)) {
      rows.push({
        value,
        word: wordOf(field, value),
        count: facet === undefined ? null : 0,
        chosen: true,
      });
    }
  }
  const order = field.order;
  if (order === undefined) {
    // named values (maker, family, author, licence) go from the largest count down, equal counts by name (a count not yet known last)
    return rows.toSorted(
      (a, b) => (b.count ?? -1) - (a.count ?? -1) || a.word.localeCompare(b.word, 'en'),
    );
  }
  const rank = (value: string): number => {
    const at = order.indexOf(value);
    return at === -1 ? order.length : at;
  };
  return rows.toSorted((a, b) => rank(a.value) - rank(b.value));
}

/** The name of each provider as a card and a menu say it; a file of the user's own reads «Свій файл», as its card has always said. */
export const PROVIDER_WORDS: Readonly<Record<Provider, string>> = {
  huggingface: 'Hugging Face',
  openmodeldb: 'OpenModelDB',
  github: 'GitHub',
  civitai: 'Civitai',
  get local() {
    return words().localProvider;
  },
};

/** The words of the makers the studio names by an id: the model files of his own (`LOCAL_MAKER`) read as their card has always said. */
export const MAKER_WORDS: Readonly<Record<string, string>> = {
  get [LOCAL_MAKER]() {
    return words().localProvider;
  },
};

/** A maker as a row says it: the word of an id the studio gave, else the name the catalog holds. */
export const makerWord = (maker: string): string =>
  Object.hasOwn(MAKER_WORDS, maker) ? (MAKER_WORDS[maker] ?? maker) : maker;
