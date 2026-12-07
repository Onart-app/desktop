import { describe, expect, it } from 'vitest';
import { ref } from 'vue';

import { useCatalogFacets } from './use-catalog-facets.ts';

import type { Facet } from '@onart/contracts';

const facet = (field: string): Facet => ({ field, values: [], more: 0 }) as unknown as Facet;

describe('useCatalogFacets', () => {
  it('keeps the last answer’s counts while the next one is on its way, and takes the new answer when it comes', () => {
    const data = ref<readonly Facet[] | undefined>([facet('license')]);
    const { facets } = useCatalogFacets(
      () => true,
      () => ({ data }),
    );
    expect(facets.value.map((one) => one.field)).toEqual(['license']);
    data.value = undefined;
    expect(facets.value.map((one) => one.field)).toEqual(['license']);
    data.value = [];
    expect(facets.value).toEqual([]);
  });
});
