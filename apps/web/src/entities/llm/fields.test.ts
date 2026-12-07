import { describe, expect, it } from 'vitest';

import { LLM_FIELDS } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { filterTags, readFilters } from '../../shared/lib/index.ts';
import { LLM_CATALOG_FIELDS, llmFields } from './fields.ts';

describe('the catalog fields', () => {
  it('has one catalog field for every field of the contract, in its order', () => {
    expect(LLM_CATALOG_FIELDS.map((field) => field.id)).toEqual(
      LLM_FIELDS.map((field) => field.id),
    );
  });

  it('offers «Памʼять» only with a GPU reading, one array each', () => {
    expect(llmFields(true)).toBe(LLM_CATALOG_FIELDS);
    expect(llmFields(false).map((field) => field.id)).not.toContain('memory');
    expect(llmFields(false)).toBe(llmFields(false));
  });

  it('says a changed memory: «Підтримуються» at rest is no tag, «Усі» is', () => {
    expect(filterTags(LLM_CATALOG_FIELDS, {})).toEqual([]);
    expect(filterTags(LLM_CATALOG_FIELDS, { memory: 'all' }).map((tag) => tag.text)).toEqual([
      `${w().web.entities.llm.shared.memory}: ${w().common.all}`,
    ]);
  });

  it('reads stored filters against the nine fields: unknown ids (a stored `adult` too) and wrong options are dropped', () => {
    expect(
      readFilters(LLM_CATALOG_FIELDS, {
        memory: 'vram',
        vision: 'maybe',
        maker: ['Qwen', 5],
        colour: ['red'],
        adult: 'hide',
      }),
    ).toEqual({ memory: 'vram', maker: ['Qwen'] });
  });
});
