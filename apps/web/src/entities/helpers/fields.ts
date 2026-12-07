import { HELPER_FIELDS, HELPER_FOR_ANY, HELPER_SORTS } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { LICENSE_WORDS, PROVIDER_WORDS } from '../../shared/lib/index.ts';
import { SORT_ICONS } from '../../shared/ui/index.ts';
import { forLabel, forWords } from './decoder-fits.ts';
import { tagWords } from './words.ts';

import type { CatalogField } from '../../shared/lib/index.ts';
import type { IconName, SortOption } from '../../shared/ui/index.ts';
import type {
  Facet,
  FacetValue,
  Filters,
  HelperKind,
  HelperSort,
  ModelInfo,
} from '@onart/contracts';

/** The popover's name for each field of `HELPER_FIELDS`, read in the window's language. */
const helperLabels = (): Readonly<Record<string, string>> => {
  const t = w().web.entities.helpers.fields;
  return {
    license: w().web.entities.llm.shared.license,
    scale: t.scale,
    architecture: t.architecture,
    tag: t.tag,
    provider: w().web.shared.lib.catalogQuery.providerLabel,
    for: forLabel(),
  };
};

/** The words of the scales a model may have: «×4» for the value `4`. */
const SCALE_WORDS: Readonly<Record<string, string>> = Object.fromEntries(
  [1, 2, 3, 4, 6, 8, 16].map((scale) => [String(scale), `×${String(scale)}`]),
);

/** What the widget says about a field beside the contract: the words of its values. */
const HELPER_EXTRAS: Readonly<Record<string, Partial<CatalogField>>> = {
  license: { words: LICENSE_WORDS },
  scale: { words: SCALE_WORDS },
  provider: { words: PROVIDER_WORDS },
  // «Сумісні зі встановленими» first, then the models (their names join in `withModelNames`)
  for: { order: [HELPER_FOR_ANY] },
};

/**
 * Every filter field of the helper models' catalog worded for the popover and the tags (`HELPER_FIELDS` order: licence, scale, architecture, tag). The kind is not one:
 * the select in the head owns it, so the list is of one kind at a time (`helperFilters`).
 */
export const HELPER_CATALOG_FIELDS: readonly CatalogField[] = HELPER_FIELDS.filter(
  (field) => field.id !== 'kind',
).map(
  (field) =>
    ({
      ...field,
      ...HELPER_EXTRAS[field.id],
      get label() {
        return helperLabels()[field.id] ?? field.id;
      },
      get words() {
        return field.id === 'tag' ? tagWords() : HELPER_EXTRAS[field.id]?.words;
      },
    }) as CatalogField,
);

/** The tags that read as one word (a card says «стиснення» for `jpeg` and for `compression-removal`), by word; the first of them in the table stands for the group. */
const tagGroups = (
  words: Readonly<Record<string, string>>,
): ReadonlyMap<string, readonly string[]> =>
  Map.groupBy(Object.keys(words), (tag) => words[tag] ?? tag);

/**
 * The «Тег» facet as the cards read it: only the tags a card says in words, the tags of one word as one value (the stand-in tag, with the
 * larger of their counts: a row may carry both), the commonest first. Another facet is as it is.
 */
function wordedFacet(facet: Facet): Facet {
  if (facet.field !== 'tag') {
    return facet;
  }
  const words = tagWords();
  const groups = tagGroups(words);
  const counts = new Map<string, number>();
  for (const { value, count } of facet.values) {
    if (Object.hasOwn(words, value)) {
      const one = groups.get(words[value] ?? '')?.[0] ?? value;
      counts.set(one, Math.max(counts.get(one) ?? 0, count));
    }
  }
  const values: FacetValue[] = [...counts]
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  return { ...facet, values };
}

/** The counts of the popover as the cards word them (`wordedFacet`). */
export const helperFacets = (facets: readonly Facet[]): Facet[] => facets.map(wordedFacet);

/**
 * The fields the popover lists for the kind shown: those that hold a value in it. `facets` are the kind's counts with no other filter, and `tags` the whole
 * «Тег» list (the commonest values alone may all be tags no card words). Until they arrive every field stands, so the filter button does not pop in; none
 * left means the head has no filter button. «Для моделі» names the installed image models (`models`, from `models.list`) by their names.
 */
export function shownFields(
  facets: readonly Facet[] | undefined,
  tags: readonly Facet[] | undefined,
  models?: readonly Pick<ModelInfo, 'id' | 'name'>[],
): readonly CatalogField[] {
  const named = HELPER_CATALOG_FIELDS.map((field) =>
    field.id === 'for' ? { ...field, words: forWords(models) } : field,
  );
  if (facets === undefined || tags === undefined) {
    return named;
  }
  const held = new Set(
    helperFacets([...facets.filter((facet) => facet.field !== 'tag'), ...tags])
      .filter((facet) => facet.values.length > 0)
      .map((facet) => facet.field),
  );
  return named.filter((field) => held.has(field.id));
}

/**
 * The filters the list is asked with: the popover's for the `fields` shown (a field the kind does not hold filters nothing, as it is not drawn), the tags
 * of a word all standing, and the kind the select holds.
 */
export function helperFilters(
  filters: Filters,
  kind: HelperKind,
  fields: readonly CatalogField[] = HELPER_CATALOG_FIELDS,
): Filters {
  const shown = new Set(fields.map((field) => field.id));
  const own = Object.fromEntries(Object.entries(filters).filter(([field]) => shown.has(field)));
  const tags = filters.tag;
  return {
    ...own,
    ...(Array.isArray(tags) && shown.has('tag') ? { tag: standingTags(tags) } : {}),
    kind: [kind],
  };
}

const sortLabel = (value: HelperSort): string => {
  const own = w().web.entities.helpers.sorts;
  return {
    recommended: w().web.shared.lib.hubWords.recommendedSort,
    name: own.name,
    new: w().web.entities.llm.shared.fresh,
    size: own.size,
  }[value];
};

/** The icons of the sorts the other catalogs have not: the name's label and the size on disk. */
const SORT_OWN_ICONS: Readonly<Record<HelperSort, IconName>> = {
  recommended: SORT_ICONS.recommended,
  name: 'words',
  new: SORT_ICONS.new,
  size: 'on-disk',
};

/** The sorts in the order the menu lists them; «Рекомендовані» (the studio's order inside each kind) is the default. */
export const HELPER_SORT_OPTIONS: readonly SortOption[] = HELPER_SORTS.map((value) => ({
  value,
  get label() {
    return sortLabel(value);
  },
  icon: SORT_OWN_ICONS[value],
}));

/** Whether `value` is one of the catalog's sorts. */
export const isHelperSort = (value: string): value is HelperSort =>
  (HELPER_SORTS as readonly string[]).includes(value);

/** The tags a filter of `tags` asks for, every tag of the same word standing (a card says one word for `jpeg` and for `compression-removal`). */
function standingTags(tags: readonly string[]): string[] {
  const words = tagWords();
  const groups = tagGroups(words);
  return [...new Set(tags.flatMap((tag) => groups.get(words[tag] ?? '') ?? [tag]))];
}
