import { LORA_FIELDS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { filterTags, readFilters } from '../../shared/lib/index.ts';
import { LORA_CATALOG_FIELDS, LORA_REST_FILTERS, loraFields } from './fields.ts';

describe('the catalog fields', () => {
  it('has one catalog field for every field of the contract, in its order', () => {
    expect(LORA_CATALOG_FIELDS.map((field) => field.id)).toEqual(
      LORA_FIELDS.map((field) => field.id),
    );
  });

  it('offers «Базова модель» only when the studio counts it, one array each', () => {
    expect(loraFields(true)).toBe(LORA_CATALOG_FIELDS);
    expect(loraFields(false).map((field) => field.id)).not.toContain('base');
    expect(loraFields(false)).toBe(loraFields(false));
  });

  it('says only what was changed: «Без 18+» and «Сумісні» at rest are no tags, «З 18+» and «Усі» are', () => {
    expect(filterTags(LORA_CATALOG_FIELDS, LORA_REST_FILTERS)).toEqual([]);
    expect(
      filterTags(LORA_CATALOG_FIELDS, { adult: 'show', compat: 'any' }).map((tag) => tag.text),
    ).toEqual([
      `18+: ${w().web.shared.lib.catalogQuery.adult.show ?? ''}`,
      `${w().web.entities.lora.fields.compat}: ${w().common.all}`,
    ]);
  });

  it('offers «Свої» among the origins: a tag says it, «Усі» is not one', () => {
    expect(filterTags(LORA_CATALOG_FIELDS, { ...LORA_REST_FILTERS, origin: 'own' })).toEqual([
      {
        field: 'origin',
        text: `${w().web.entities.lora.fields.origin}: ${w().web.entities.lora.fields.own}`,
      },
    ]);
  });

  it('reads stored filters against the fields: unknown ids and wrong options are dropped', () => {
    expect(
      readFilters(LORA_CATALOG_FIELDS, {
        adult: 'only',
        compat: 'maybe',
        author: ['acme', 5],
        colour: ['red'],
      }),
    ).toEqual({ adult: 'only', author: ['acme'] });
  });
});
