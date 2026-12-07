import { DIFFUSION_FIELDS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { chosenOf, filterTags, readFilters, resetFilters } from '../../shared/lib/index.ts';
import { DIFFUSION_CATALOG_FIELDS, diffusionFields } from './fields.ts';

describe('the catalog fields', () => {
  it('has one catalog field for every field of the contract, in its order', () => {
    expect(DIFFUSION_CATALOG_FIELDS.map((field) => field.id)).toEqual(
      DIFFUSION_FIELDS.map((field) => field.id),
    );
  });

  it('leaves «Памʼять» out without a GPU reading, and keeps one array for each case', () => {
    expect(diffusionFields(true).map((field) => field.id)).toEqual([
      'memory',
      'adult',
      'maker',
      'license',
      'size',
      'provider',
    ]);
    expect(diffusionFields(false).map((field) => field.id)).toEqual([
      'adult',
      'maker',
      'license',
      'size',
      'provider',
    ]);
    expect(diffusionFields(false)).toBe(diffusionFields(false));
    expect(diffusionFields(true)).toBe(DIFFUSION_CATALOG_FIELDS);
  });

  it('shows no memory tag at its default, and one once another option is chosen', () => {
    expect(filterTags(DIFFUSION_CATALOG_FIELDS, {})).toEqual([]);
    expect(filterTags(DIFFUSION_CATALOG_FIELDS, { memory: 'all' }).map((tag) => tag.text)).toEqual([
      `${w().web.entities.llm.shared.memory}: ${w().common.all}`,
    ]);
    expect(
      filterTags(
        DIFFUSION_CATALOG_FIELDS,
        resetFilters(DIFFUSION_CATALOG_FIELDS, { memory: 'all' }),
      ),
    ).toEqual([]);
  });

  it('reads stored filters against the fields: unknown ids and wrong kinds are dropped', () => {
    const read = readFilters(DIFFUSION_CATALOG_FIELDS, {
      memory: 'vram',
      maker: ['Qwen', 5],
      colour: ['red'],
      size: 'big',
    });
    expect(read).toEqual({ memory: 'vram', maker: ['Qwen'] });
    const memory = DIFFUSION_CATALOG_FIELDS.find((field) => field.id === 'memory');
    expect(memory === undefined ? [] : chosenOf(memory, read)).toEqual(['vram']);
  });
});
