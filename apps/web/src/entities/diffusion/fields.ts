import { DIFFUSION_FIELDS, DIFFUSION_SORTS, SIZE_CLASSES } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import {
  ADULT_WORDS,
  LICENSE_WORDS,
  MAKER_WORDS,
  MEMORY_WORDS,
  PROVIDER_WORDS,
  SIZE_WORDS,
} from '../../shared/lib/index.ts';
import { SORT_ICONS } from '../../shared/ui/index.ts';

import type { CatalogField } from '../../shared/lib/index.ts';
import type { SortOption } from '../../shared/ui/index.ts';
import type { DiffusionSort } from '@onart/contracts';

/** The popover's name for each field of `DIFFUSION_FIELDS`, read in the window's language. */
const diffusionLabels = (): Readonly<Record<string, string>> => {
  const t = w().web.entities.llm.shared;
  return {
    memory: t.memory,
    adult: '18+',
    maker: t.maker,
    license: t.license,
    size: t.size,
    provider: w().web.shared.lib.catalogQuery.providerLabel,
  };
};

/** What the widget says about a field beside the contract: its words and the order of its values. */
const DIFFUSION_EXTRAS: Readonly<Record<string, Partial<CatalogField>>> = {
  // the default hides the red rows and is how the catalog opens: no tag until «Усі» or «Лише VRAM» is chosen
  memory: { words: MEMORY_WORDS },
  // the default leaves the Hugging Face repos marked 18+ out («Без 18+»): no tag until another option is chosen
  adult: { words: ADULT_WORDS },
  maker: { words: MAKER_WORDS },
  license: { words: LICENSE_WORDS },
  size: { words: SIZE_WORDS, order: SIZE_CLASSES },
  provider: { words: PROVIDER_WORDS },
};

/**
 * Every filter field of the «Моделі зображень» catalog worded for the popover and the tags (`DIFFUSION_FIELDS` order): «Памʼять», «18+», «Розробник»,
 * «Ліцензія», «Розмір». It is what a stored filter is read against (`readFilters`), so a saved memory choice survives a moment without a GPU reading.
 */
export const DIFFUSION_CATALOG_FIELDS: readonly CatalogField[] = DIFFUSION_FIELDS.map(
  (field) =>
    ({
      ...field,
      ...DIFFUSION_EXTRAS[field.id],
      get label() {
        return diffusionLabels()[field.id] ?? field.id;
      },
    }) as CatalogField,
);

/** The fields without «Памʼять»: with no GPU reading every row is `unknown` and the select would filter nothing. */
const WITHOUT_MEMORY: readonly CatalogField[] = DIFFUSION_CATALOG_FIELDS.filter(
  (field) => field.id !== 'memory',
);

/** The fields the head offers: all with a GPU reading, all but «Памʼять» without. One array each, so the head is not redrawn for nothing. */
export const diffusionFields = (hasGpu: boolean): readonly CatalogField[] =>
  hasGpu ? DIFFUSION_CATALOG_FIELDS : WITHOUT_MEMORY;

/** The catalog's sorts in the order the menu lists them, each with its own icon (`SORT_ICONS`, the same one in every catalog); a label is read at each access. */
export const DIFFUSION_SORT_OPTIONS: readonly SortOption[] = [
  {
    value: 'popular',
    get label() {
      return w().web.entities.llm.shared.popular;
    },
    icon: SORT_ICONS.popular,
  },
  {
    value: 'new',
    get label() {
      return w().web.entities.llm.shared.fresh;
    },
    icon: SORT_ICONS.new,
  },
  {
    value: 'recommended',
    get label() {
      return w().web.shared.lib.hubWords.recommendedSort;
    },
    icon: SORT_ICONS.recommended,
  },
];

/** Whether `value` is one of the catalog's sorts. */
export const isDiffusionSort = (value: string): value is DiffusionSort =>
  DIFFUSION_SORTS.some((one) => one === value);
