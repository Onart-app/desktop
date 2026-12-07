import type { FacetField } from './facets.ts';
import type { Provider } from '@onart/contracts';

// Where a catalog row's list comes from (the provider, one mechanic for every catalog): the filter field and the host rule. Pure.

/** The provider each known host of a page belongs to; `www.` is dropped before the lookup. */
const HOSTS: Readonly<Record<string, Provider>> = {
  'huggingface.co': 'huggingface',
  'openmodeldb.info': 'openmodeldb',
  'github.com': 'github',
  'civitai.com': 'civitai',
};

/** The provider of a page address by its host; `undefined` for an address that is none or a host no provider owns. */
export function providerOfUrl(url: string | undefined): Provider | undefined {
  if (url === undefined) {
    return undefined;
  }
  try {
    return HOSTS[new URL(url).hostname.replace(/^www\./, '')];
  } catch {
    // not an address: no host, so no provider
    return undefined;
  }
}

/** The `provider` filter field over a catalog's rows (mirrors contracts' `PROVIDER_FIELD`): a row counts once under its provider. */
export const providerField = <Row>(of: (row: Row) => Provider): FacetField<Row> => ({
  id: 'provider',
  kind: 'multi',
  values: (row) => [of(row)],
});
