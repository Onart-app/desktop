import { w } from '../i18n/index.ts';
import { describe, expect, it } from 'vitest';

import { PROVIDER_WORDS } from './catalog-query.ts';
import {
  ANY_PROVIDER,
  LOCAL_SOURCES,
  pickProvider,
  providerChoice,
  providerCounts,
} from './provider-choice.ts';

import type { CatalogField } from './catalog-query.ts';
import type { Facet } from '@onart/contracts';

const FIELDS: readonly CatalogField[] = [
  {
    id: 'provider',
    kind: 'multi',
    label: w().web.shared.lib.catalogQuery.providerLabel,
    words: PROVIDER_WORDS,
  },
];
const BOTH = [
  { provider: 'huggingface', count: 40 },
  { provider: 'local', count: 2 },
] as const;

describe('the provider choice of a catalog head', () => {
  it('shows the menu for any count of sources, one included (no lone logo), and nothing for a catalog without the field', () => {
    expect(providerChoice(FIELDS, {}, [BOTH[0]]).form).toBe('menu');
    expect(providerChoice(FIELDS, {}, BOTH).form).toBe('menu');
    expect(providerChoice(FIELDS, {}, [{ provider: 'github', count: 0 }]).form).toBe('menu');
    expect(providerChoice([], {}, BOTH).form).toBe('none');
  });

  it('stacks the providers «Усі» includes, the one with most rows first, leaving out one that has none', () => {
    const counts = [
      { provider: 'civitai', count: 40 },
      { provider: 'huggingface', count: 3 },
      { provider: 'local', count: 3 },
      { provider: 'github', count: 0 },
    ] as const;
    expect(providerChoice(FIELDS, {}, counts).stack).toEqual(['civitai', 'huggingface', 'local']);
    expect(providerChoice(FIELDS, { provider: ['github'] }, counts).stack).not.toContain('github');
  });

  it('lists every source with its count, 0 included, and keeps a chosen source in the menu whatever its count', () => {
    const chosen = providerChoice(FIELDS, { provider: ['local'] }, [
      BOTH[0],
      { provider: 'local', count: 0 },
    ]);
    expect(chosen).toMatchObject({ form: 'menu', chosen: 'local' });
    expect(chosen.choices.map((one) => one.provider)).toEqual(['huggingface', 'local']);
  });

  it('reads two providers the popover chose as «Усі», and writes one state for both places: a provider is the field’s only value, «Усі» clears it', () => {
    expect(
      providerChoice(FIELDS, { provider: ['huggingface', 'local'] }, BOTH).chosen,
    ).toBeUndefined();
    expect(pickProvider(FIELDS, { provider: ['huggingface', 'local'] }, 'local')).toEqual({
      provider: ['local'],
    });
    expect(pickProvider(FIELDS, { provider: ['local'] }, ANY_PROVIDER)).toEqual({});
  });

  it('counts every source of the catalog, the largest count first and equal counts by name, a source the answer lacks at 0 and a value that is none left out', () => {
    const answer: Facet[] = [
      {
        field: 'provider',
        kind: 'multi',
        more: 0,
        values: [
          { value: 'huggingface', count: 21 },
          { value: 'openmodeldb', count: 672 },
          { value: 'elsewhere', count: 9 },
        ],
      },
    ];
    expect(providerCounts(answer, LOCAL_SOURCES.upscaler)).toEqual([
      { provider: 'openmodeldb', count: 672 },
      { provider: 'huggingface', count: 21 },
      { provider: 'local', count: 0 },
    ]);
    expect(providerCounts(undefined, LOCAL_SOURCES.loras)).toEqual([
      { provider: 'huggingface', count: 0 },
      { provider: 'local', count: 0 },
    ]);
  });
});
