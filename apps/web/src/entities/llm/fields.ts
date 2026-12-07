import { LLM_FIELDS, LLM_HUB_SORTS, SIZE_CLASSES } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { MEMORY_WORDS, PROVIDER_WORDS, SIZE_WORDS } from '../../shared/lib/index.ts';
import { SORT_ICONS } from '../../shared/ui/index.ts';

import type { CatalogField } from '../../shared/lib/index.ts';
import type { SortOption } from '../../shared/ui/index.ts';
import type { LlmHubSort } from '@onart/contracts';

/** The popover's name for each field of `LLM_FIELDS`, read in the window's language. */
const llmLabels = (): Readonly<Record<string, string>> => {
  const t = w().web.entities.llm;
  return {
    memory: t.shared.memory,
    maker: t.shared.maker,
    family: t.fields.family,
    author: t.shared.author,
    quant: t.fields.quant,
    size: t.shared.size,
    context: t.fields.context,
    vision: t.fields.vision,
    license: t.shared.license,
    provider: w().web.shared.lib.catalogQuery.providerLabel,
  };
};

/** What the widget says about a field beside the contract: its words and the order of its values. */
const LLM_EXTRAS: Readonly<Record<string, Partial<CatalogField>>> = {
  // the studio's default leaves out what fits neither the GPU nor the RAM and is how the catalog opens: no tag until another option is chosen
  memory: { words: MEMORY_WORDS },
  size: { words: SIZE_WORDS, order: SIZE_CLASSES },
  provider: { words: PROVIDER_WORDS },
};

/** The words of the fields whose values the studio words itself, read when asked. */
const LLM_LAZY_WORDS: Readonly<Record<string, () => Record<string, string>>> = {
  context: () => ({
    any: w().web.entities.llm.fields.contextAny,
    '8k': '≥ 8k',
    '32k': '≥ 32k',
    '128k': '≥ 128k',
  }),
  vision: () => ({
    any: w().web.entities.llm.shared.all,
    yes: w().web.entities.llm.fields.visionYes,
  }),
};

/**
 * Every filter field of the «Асистент» catalog worded for the popover and the tags (`LLM_FIELDS` order): «Памʼять» (the «Підтримуються» of the
 * helper's old switch), «Розробник», «Сімейство», «Автор», «Квант», «Розмір», «Контекст», «Зір», «Ліцензія». It is what a stored filter is read against (`readFilters`).
 */
export const LLM_CATALOG_FIELDS: readonly CatalogField[] = LLM_FIELDS.map(
  (field) =>
    ({
      ...field,
      ...LLM_EXTRAS[field.id],
      // read at each access, so the fields kept here follow a switch of language
      get label() {
        return llmLabels()[field.id] ?? field.id;
      },
      get words() {
        return LLM_LAZY_WORDS[field.id]?.() ?? LLM_EXTRAS[field.id]?.words;
      },
    }) as CatalogField,
);

/** The fields without «Памʼять»: with no GPU reading every fit is `unknown` and the select would filter nothing. */
const WITHOUT_MEMORY: readonly CatalogField[] = LLM_CATALOG_FIELDS.filter(
  (field) => field.id !== 'memory',
);

/** The fields the head offers: all nine with a GPU reading, eight without. One array each, so the head is not redrawn for nothing. */
export const llmFields = (hasGpu: boolean): readonly CatalogField[] =>
  hasGpu ? LLM_CATALOG_FIELDS : WITHOUT_MEMORY;

const sortLabel = (value: LlmHubSort): string => {
  const t = w().web.entities.llm.shared;
  return {
    recommended: w().web.shared.lib.hubWords.recommendedSort,
    popular: t.popular,
    liked: t.liked,
    new: t.fresh,
  }[value];
};

/** The catalog's sorts in the order the menu lists them, each with its own icon (`SORT_ICONS`, the same one in every catalog); «Рекомендовані» is the default. */
export const LLM_SORT_OPTIONS: readonly SortOption[] = LLM_HUB_SORTS.map((value) => ({
  value,
  get label() {
    return sortLabel(value);
  },
  icon: SORT_ICONS[value],
}));
