import { LORA_FIELDS } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { ADULT_WORDS, PROVIDER_WORDS } from '../../shared/lib/index.ts';
import { SORT_ICONS } from '../../shared/ui/index.ts';
import { HUB_SORTS } from './hub-view.ts';

import type { CatalogField } from '../../shared/lib/index.ts';
import type { SortOption } from '../../shared/ui/index.ts';
import type { Filters } from '@onart/contracts';

/** The popover's name for each field of `LORA_FIELDS`, read in the window's language. */
const loraLabels = (): Readonly<Record<string, string>> => {
  const t = w().web.entities.lora.fields;
  const shared = w().web.entities.llm.shared;
  return {
    adult: '18+',
    compat: t.compat,
    author: shared.author,
    base: t.base,
    license: shared.license,
    triggers: t.triggers,
    origin: t.origin,
    provider: w().web.shared.lib.catalogQuery.providerLabel,
  };
};

/** The option the 18+ field opens at: the 18+ repos left out. */
const ADULT_REST = 'hide';

/** What the widget says about a field beside the contract: its words and the option the catalog opens at. */
const LORA_EXTRAS: Readonly<Record<string, Partial<CatalogField>>> = {
  // the catalog opens at «Без 18+»: no tag until another option is chosen
  adult: { words: ADULT_WORDS, rest: ADULT_REST },
  provider: { words: PROVIDER_WORDS },
};

/**
 * The words of the fields whose values the studio words itself, read when asked.
 * «Усі» of the compatibility lists the repos whose every checked file is for another model too; the default hides them and is how the catalog opens;
 * «Свої» of the origin: the files that did not come from Hugging Face.
 */
const LORA_LAZY_WORDS: Readonly<Record<string, () => Record<string, string>>> = {
  compat: () => ({
    compatible: w().web.entities.lora.fields.compatible,
    any: w().web.entities.llm.shared.all,
  }),
  triggers: () => ({
    any: w().web.entities.llm.shared.all,
    has: w().web.entities.lora.fields.has,
  }),
  origin: () => ({
    any: w().web.entities.llm.shared.all,
    own: w().web.entities.lora.fields.own,
  }),
};

/**
 * Every filter field of the «LoRA» catalog worded for the popover and the tags (`LORA_FIELDS` order): «18+», «Сумісність», «Автор»,
 * «Базова модель», «Ліцензія», «Тригер-слова», «Походження» (Усі | Свої). It is what a stored filter is read against (`readFilters`).
 */
export const LORA_CATALOG_FIELDS: readonly CatalogField[] = LORA_FIELDS.map(
  (field) =>
    ({
      ...field,
      ...LORA_EXTRAS[field.id],
      get label() {
        return loraLabels()[field.id] ?? field.id;
      },
      get words() {
        return LORA_LAZY_WORDS[field.id]?.() ?? LORA_EXTRAS[field.id]?.words;
      },
    }) as CatalogField,
);

/** The fields without «Базова модель»: a model with one hub base has nothing to choose between (its facet is not answered). */
const WITHOUT_BASE: readonly CatalogField[] = LORA_CATALOG_FIELDS.filter(
  (field) => field.id !== 'base',
);

/** The fields the head offers: all seven when the studio counts a base facet (the model's manifest names several) or one is chosen, six otherwise. One array each. */
export const loraFields = (withBase: boolean): readonly CatalogField[] =>
  withBase ? LORA_CATALOG_FIELDS : WITHOUT_BASE;

/** The filters the studio rests at: the 18+ repos left out; every other field at its default. */
export const LORA_REST_FILTERS: Filters = { adult: ADULT_REST };

const SORT_ICON: Readonly<Record<string, SortOption['icon']>> = SORT_ICONS;

/** The catalog's sorts in the order the menu lists them, each with its own icon (`SORT_ICONS`, the same one in every catalog). */
export const LORA_SORT_OPTIONS: readonly SortOption[] = HUB_SORTS.map((sort) => ({
  value: sort.value,
  get label() {
    return sort.label;
  },
  icon: SORT_ICON[sort.value],
}));
