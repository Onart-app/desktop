import { chosenOf, PROVIDER_FIELD, PROVIDER_WORDS, setFilter } from './catalog-query.ts';

import type { CatalogField } from './catalog-query.ts';
import type { Facet, Filters, Provider } from '@onart/contracts';

// The provider choice of a catalog's head: «Усі» or one provider, read from and written to the one `provider` field of the filters,
// so the head's button and the filter popover's «Джерело» are two views of one state. Pure.

/** How many rows a provider has under the catalog's query (the other filters and the typed text applied). */
export interface ProviderCount {
  readonly provider: Provider;
  readonly count: number;
}

/** The menu value of «Усі»: no provider asked for (`PROVIDERS` never holds it). */
export const ANY_PROVIDER = 'any';

/** What the head draws for the provider choice. */
export interface ProviderChoice {
  /** `none`: the catalog has no source field; `menu`: the button and its menu (one source is a menu too: its logo, its count and «Усі»). */
  readonly form: 'none' | 'menu';
  /** The sources the menu lists, each with its count, the one with most rows first (ties by name): every source the catalog can have, those with no row now included. */
  readonly choices: readonly ProviderCount[];
  /** The one provider chosen; `undefined` for «Усі» (and for several chosen in the popover, which the button shows as «Усі»). */
  readonly chosen: Provider | undefined;
  /** The providers «Усі» includes, the one with most rows first: those with rows under the query. */
  readonly stack: readonly Provider[];
}

/** The provider values the filters hold, when the catalog has the field. */
function chosenProviders(field: CatalogField | undefined, filters: Filters): readonly string[] {
  return field === undefined ? [] : chosenOf(field, filters);
}

/**
 * What the head shows of the provider choice: nothing for a catalog without the `provider` field; else the menu, whatever the count of sources (every
 * source the catalog can have is listed with its count, 0 included; a source at 0 shows the empty state). `counts` is as {@link providerCounts} gives it.
 */
export function providerChoice(
  fields: readonly CatalogField[],
  filters: Filters,
  counts: readonly ProviderCount[],
): ProviderChoice {
  const field = fields.find((one) => one.id === PROVIDER_FIELD);
  const picked = chosenProviders(field, filters);
  const chosen =
    picked.length === 1 ? counts.find((one) => one.provider === picked[0])?.provider : undefined;
  const stack = counts.filter((one) => one.count > 0).map((one) => one.provider);
  return {
    form: field === undefined || counts.length === 0 ? 'none' : 'menu',
    choices: counts,
    chosen,
    stack,
  };
}

/** `filters` after a pick of the menu: «Усі» clears the field, a provider is the field's one value. */
export function pickProvider(
  fields: readonly CatalogField[],
  filters: Filters,
  value: string,
): Filters {
  return setFilter(fields, filters, PROVIDER_FIELD, value === ANY_PROVIDER ? [] : [value]);
}

/**
 * The sources of each local catalog: every one it can have, its hubs and «Свій файл». The image models' files are Hugging Face's (ComfyUI is how the studio runs a model, no source); LoRA's and the assistant's are Hugging Face's (Civitai joins LoRA's with its
 * list); the upscalers' and the restorers' are OpenModelDB's and Hugging Face's, the cut-outs' Hugging Face's, the preview decoders' Hugging Face's and GitHub's.
 */
export const LOCAL_SOURCES = {
  models: ['huggingface', 'local'],
  loras: ['huggingface', 'local'],
  llm: ['huggingface', 'local'],
  upscaler: ['openmodeldb', 'huggingface', 'local'],
  restorer: ['openmodeldb', 'huggingface', 'local'],
  cutout: ['huggingface', 'local'],
  'preview-decoder': ['huggingface', 'github', 'local'],
} as const satisfies Readonly<Record<string, readonly Provider[]>>;

/**
 * The counts of the sources `sources` a catalog's facets answer gives (`field: 'provider'`): every source listed, a source the answer does not name at 0 (before the answer arrives, all at 0), the one with most rows
 * first and equal counts in the order of the names. A value of the answer that is not one of `sources` is left out.
 */
export function providerCounts(
  facets: readonly Facet[] | undefined,
  sources: readonly Provider[],
): ProviderCount[] {
  const values = facets?.find((facet) => facet.field === 'provider')?.values ?? [];
  return sources
    .map((provider) => ({
      provider,
      count: values.find((one) => one.value === provider)?.count ?? 0,
    }))
    .toSorted(
      (a, b) =>
        b.count - a.count ||
        PROVIDER_WORDS[a.provider].localeCompare(PROVIDER_WORDS[b.provider], 'en'),
    );
}

/** The scope of the facets request that counts the providers: the one field, every value (the head's choice asks for it whenever it is drawn). */
export const PROVIDER_FACET_SCOPE = { field: 'provider', all: true } as const;
