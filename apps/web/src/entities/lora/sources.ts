import { ProviderSchema } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { chosenOf, LOCAL_SOURCES } from '../../shared/lib/index.ts';

import type { CatalogField } from '../../shared/lib/index.ts';
import type { Filters, Provider } from '@onart/contracts';

/**
 * The sources of the «LoRA» catalog's choice for one model: the providers its list draws on (`HubList.sources`: Hugging Face, and Civitai where the model's family has a Civitai
 * base name) and «Свій файл». Before the answer, the catalog's own `LOCAL_SOURCES`. A source the user picked that the list does not draw on (Civitai kept as the pick for a model whose family has no Civitai base name) stays
 * in the choice, so the head shows the pick as stored and not «Усі».
 */
export function loraSources(
  listed: readonly Provider[] | undefined,
  picked: readonly string[] = [],
): readonly Provider[] {
  const drawn: readonly Provider[] =
    listed === undefined
      ? LOCAL_SOURCES.loras
      : [...listed.filter((one) => one !== 'local'), 'local'];
  const kept = picked.flatMap((one) => {
    const provider = ProviderSchema.safeParse(one);
    return provider.success && !drawn.includes(provider.data) ? [provider.data] : [];
  });
  return kept.length === 0 ? drawn : [...drawn, ...kept];
}

/** What an empty list says when Civitai alone is chosen for a model whose family has no Civitai base name: the reason there is nothing. */
export const noCivitaiForModel = (): string => w().web.entities.lora.noCivitai;

/**
 * Whether the list is empty for want of a source: Civitai is the only source the filters choose, and the list's answer (`listed`: the providers it draws on, `undefined` while
 * none has come) says the model's family has no Civitai base name.
 */
export function civitaiMissing(
  fields: readonly CatalogField[],
  filters: Filters,
  listed: readonly Provider[] | undefined,
): boolean {
  const field = fields.find((one) => one.id === 'provider');
  const picked = field === undefined ? [] : chosenOf(field, filters);
  return (
    listed !== undefined &&
    picked.length === 1 &&
    picked[0] === 'civitai' &&
    !listed.includes('civitai')
  );
}
