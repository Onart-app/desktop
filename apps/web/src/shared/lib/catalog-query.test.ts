import {
  DIFFUSION_FIELDS,
  LLM_FIELDS,
  LOCAL_MAKER,
  LORA_FIELDS,
  SIZE_CLASSES,
} from '@onart/contracts';
import { uk } from '@onart/i18n';
import { describe, expect, it } from 'vitest';

import { readSavedCatalog } from './saved-catalog.ts';

import {
  chosenOf,
  clearFilter,
  cutCount,
  facetRows,
  filterTags,
  isActive,
  isFiltering,
  MEMORY_WORDS,
  offeredFields,
  readFilters,
  resetFilters,
  setFilter,
  SIZE_WORDS,
  toggleValue,
  wordOf,
} from './catalog-query.ts';

import type { Facet } from '@onart/contracts';

import type { CatalogField } from './catalog-query.ts';

/** The «Асистент» catalog's fields as its widget would word them, and a select that opens off its contract default (the 18+ one). */
const FIELDS: readonly CatalogField[] = [
  { ...LLM_FIELDS[0], label: 'Memory', words: MEMORY_WORDS },
  { ...LLM_FIELDS[1], label: 'Maker' },
  { ...LLM_FIELDS[4], label: 'Quant' },
  { ...LLM_FIELDS[5], label: 'Size', words: SIZE_WORDS, order: SIZE_CLASSES },
  { ...LLM_FIELDS[7], label: 'Vision', words: { any: 'Any', yes: 'Yes' } },
  {
    ...LORA_FIELDS[0],
    label: '18+',
    rest: 'hide',
    words: { hide: 'No 18+', show: 'With 18+', only: 'Only 18+' },
  },
];

/** The field of `id`: the tests name fields instead of counting them. */
function field(id: string): CatalogField {
  const found = FIELDS.find((one) => one.id === id);
  if (found === undefined) {
    throw new Error(`no field ${id}`);
  }
  return found;
}

describe('the words', () => {
  it('reads a value as itself when no word names it', () => {
    expect(wordOf(field('memory'), 'vram')).toBe(uk.web.shared.lib.catalogQuery.memory.vram);
    expect(wordOf(field('maker'), 'Qwen')).toBe('Qwen');
  });
});

describe('what a field holds', () => {
  it('reads a single field as its default and a multi field as empty until chosen', () => {
    expect(chosenOf(field('memory'), {})).toEqual(['vram-ram']);
    expect(chosenOf(field('maker'), {})).toEqual([]);
    expect(chosenOf(field('maker'), { maker: ['Qwen'] })).toEqual(['Qwen']);
  });

  it('is active while a single field is off how the catalog opens and a multi field holds a value', () => {
    // the memory's default «VRAM і RAM» is how the catalog opens, so it is no tag; the 18+ one opens at «Без 18+», which is not the contract's default
    expect(isActive(field('memory'), {})).toBe(false);
    expect(isActive(field('memory'), { memory: 'all' })).toBe(true);
    expect(isActive(field('adult'), { adult: 'hide' })).toBe(false);
    expect(isActive(field('adult'), {})).toBe(true);
    expect(isActive(field('maker'), {})).toBe(false);
    expect(isActive(field('maker'), { maker: ['Qwen'] })).toBe(true);
  });

  it('lights the filter button exactly while a tag shows: never at rest nor after «Скинути»', () => {
    expect(isFiltering(FIELDS, { adult: 'hide' })).toBe(false);
    expect(isFiltering(FIELDS, { adult: 'hide', memory: 'all' })).toBe(true);
    expect(isFiltering(FIELDS, { adult: 'hide', maker: ['Qwen'] })).toBe(true);
    expect(isFiltering(FIELDS, { adult: 'hide', maker: [] })).toBe(false);
    const reset = resetFilters(FIELDS, { maker: ['Qwen'] });
    expect(isFiltering(FIELDS, reset)).toBe(filterTags(FIELDS, reset).length > 0);
    expect(isFiltering(FIELDS, reset)).toBe(false);
  });
});

describe('changing the filters', () => {
  it('keeps {} for "no filter": a single field at its default and an emptied multi field leave no key', () => {
    expect(setFilter(FIELDS, {}, 'memory', 'vram-ram')).toEqual({});
    expect(setFilter(FIELDS, {}, 'memory', 'vram')).toEqual({ memory: 'vram' });
    expect(setFilter(FIELDS, { maker: ['Qwen'] }, 'maker', [])).toEqual({});
    expect(setFilter(FIELDS, {}, 'maker', ['Qwen', 'Qwen', 'Google'])).toEqual({
      maker: ['Qwen', 'Google'],
    });
    expect(setFilter(FIELDS, { memory: 'all' }, 'nothing', 'x')).toEqual({ memory: 'all' });
  });

  it('toggles one value of a multi field and sets the option of a single one', () => {
    const one = toggleValue(FIELDS, {}, 'quant', 'Q4_K_M');
    const two = toggleValue(FIELDS, one, 'quant', 'Q5_K_M');
    expect(two).toEqual({ quant: ['Q4_K_M', 'Q5_K_M'] });
    expect(toggleValue(FIELDS, two, 'quant', 'Q4_K_M')).toEqual({ quant: ['Q5_K_M'] });
    expect(toggleValue(FIELDS, {}, 'memory', 'all')).toEqual({ memory: 'all' });
  });

  it('clears a field back to how the catalog opens: the memory to its default, the 18+ to «Без 18+»', () => {
    expect(clearFilter(FIELDS, { memory: 'vram', maker: ['Qwen'] }, 'maker')).toEqual({
      memory: 'vram',
    });
    expect(clearFilter(FIELDS, { memory: 'all' }, 'memory')).toEqual({});
    expect(clearFilter(FIELDS, { adult: 'show' }, 'adult')).toEqual({ adult: 'hide' });
  });

  it('resets every field to how the catalog opens', () => {
    const now = { memory: 'vram', maker: ['Qwen'], quant: ['Q4_K_M'], vision: 'yes' };
    const reset = resetFilters(FIELDS, now);
    expect(reset).toEqual({ adult: 'hide' });
    expect(filterTags(FIELDS, reset)).toEqual([]);
  });
});

describe('tags', () => {
  it('shows none at rest and one per changed field, in the field order', () => {
    expect(filterTags(FIELDS, { adult: 'hide' })).toEqual([]);
    const tags = filterTags(FIELDS, {
      adult: 'show',
      memory: 'all',
      maker: ['Qwen'],
      quant: ['Q4_K_M', 'Q5_K_M'],
      vision: 'yes',
    });
    expect(tags.map((tag) => [tag.field, tag.text])).toEqual([
      ['memory', `Memory: ${uk.web.shared.lib.catalogQuery.memory.all ?? ''}`],
      ['maker', 'Maker: Qwen'],
      ['quant', 'Quant: Q4_K_M, Q5_K_M'],
      ['vision', 'Vision: Yes'],
      ['adult', '18+: With 18+'],
    ]);
  });

  it('counts more than two values and keeps the list for the tooltip', () => {
    const [tag] = filterTags(FIELDS, { adult: 'hide', quant: ['Q4_K_M', 'Q5_K_M', 'Q6_K'] });
    expect(tag).toEqual({ field: 'quant', text: 'Quant: 3', hint: 'Q4_K_M, Q5_K_M, Q6_K' });
  });

  it('round-trips with the filters: a tag’s × leaves the tags of the other fields as they were', () => {
    const filters = { adult: 'hide', maker: ['Qwen'], quant: ['Q4_K_M'] };
    const without = clearFilter(FIELDS, filters, 'maker');
    expect(filterTags(FIELDS, without).map((tag) => tag.field)).toEqual(['quant']);
  });
});

describe('reading stored filters', () => {
  it('drops a source the studio no longer knows, and the pick that held only it', () => {
    const fields: CatalogField[] = [{ id: 'provider', kind: 'multi', label: 'Джерело' }];
    expect(readFilters(fields, { provider: ['comfyui', 'huggingface'] })).toEqual({
      provider: ['huggingface'],
    });
    expect(readFilters(fields, { provider: ['comfyui'] })).toEqual({});
  });

  it('drops unknown field ids, values of the wrong kind and unknown options', () => {
    const stored = {
      maker: ['Qwen', 3, ''],
      gone: ['x'],
      memory: 'nonsense',
      vision: 'yes',
      quant: 'Q4_K_M',
      adult: 'only',
    };
    expect(readFilters(FIELDS, stored)).toEqual({ maker: ['Qwen'], vision: 'yes', adult: 'only' });
    expect(readFilters(FIELDS, null)).toEqual({});
    expect(readFilters(FIELDS, [1])).toEqual({});
    expect(readFilters(FIELDS, 'x')).toEqual({});
  });

  it('accepts the diffusion catalog’s own fields too', () => {
    const fields: CatalogField[] = DIFFUSION_FIELDS.map((field) => ({ ...field, label: field.id }));
    expect(readFilters(fields, { memory: 'all', license: ['outputs'], size: ['<5B'] })).toEqual({
      memory: 'all',
      license: ['outputs'],
      size: ['<5B'],
    });
  });

  it('reads a saved maker of the own files, stored as their old word, as their id', () => {
    const fields: CatalogField[] = DIFFUSION_FIELDS.map((field) => ({ ...field, label: field.id }));
    const key = 'onart.diffusion.filters';
    const old = uk.web.shared.lib.catalogQuery.localProvider;
    try {
      localStorage.setItem(key, JSON.stringify({ maker: [old, 'Qwen'] }));
      expect(readSavedCatalog(key, fields)).toEqual({ filters: { maker: [LOCAL_MAKER, 'Qwen'] } });
      localStorage.setItem(key, JSON.stringify({ maker: [old, LOCAL_MAKER] }));
      expect(readSavedCatalog(key, fields)).toEqual({ filters: { maker: [LOCAL_MAKER] } });
    } finally {
      localStorage.removeItem(key);
    }
  });
});

describe('the rows of a field’s value list', () => {
  const sizes: Facet = {
    field: 'size',
    kind: 'multi',
    values: [
      { value: '<16B', count: 40 },
      { value: '40B+', count: 3 },
      { value: '<5B', count: 90 },
      { value: '<10B', count: 0 },
    ],
    more: 0,
  };

  it('orders a field by its own list (the size classes), not by count or text', () => {
    const rows = facetRows(field('size'), sizes, {});
    expect(rows.map((row) => row.value)).toEqual(['<5B', '<16B', '40B+']);
    expect(rows.map((row) => row.word)).toEqual(['< 5B', '< 16B', '≥ 40B']);
  });

  it('keeps a chosen value with a zero count, dimmed by its count, and lists nothing else at zero', () => {
    const rows = facetRows(field('size'), sizes, { size: ['<10B'] });
    expect(rows.map((row) => [row.value, row.count, row.chosen])).toEqual([
      ['<5B', 90, false],
      ['<10B', 0, true],
      ['<16B', 40, false],
      ['40B+', 3, false],
    ]);
  });

  it('adds a chosen value the facet does not list, and has no counts before the facet arrives', () => {
    const maker: Facet = {
      field: 'maker',
      kind: 'multi',
      values: [{ value: 'Qwen', count: 9 }],
      more: 4,
    };
    expect(
      facetRows(field('maker'), maker, { maker: ['Google'] }).map((row) => [row.value, row.count]),
    ).toEqual([
      ['Qwen', 9],
      ['Google', 0],
    ]);
    expect(facetRows(field('maker'), undefined, { maker: ['Google'] })).toEqual([
      { value: 'Google', word: 'Google', count: null, chosen: true },
    ]);
  });

  it('lists every option of a single field, a zero count included', () => {
    const memory: Facet = {
      field: 'memory',
      kind: 'single',
      values: [
        { value: 'vram', count: 0 },
        { value: 'vram-ram', count: 12 },
        { value: 'all', count: 30 },
      ],
      more: 0,
    };
    const rows = facetRows(field('memory'), memory, {});
    expect(rows.map((row) => [row.word, row.count, row.chosen])).toEqual([
      [uk.web.shared.lib.catalogQuery.memory.vram, 0, false],
      [uk.web.shared.lib.catalogQuery.memory['vram-ram'], 12, true],
      [uk.web.shared.lib.catalogQuery.memory.all, 30, false],
    ]);
  });
});

describe('the fields the filter offers', () => {
  /** A multi facet with the given counts (`more` 0: the list is whole). */
  const multi = (id: string, ...counts: number[]): Facet => ({
    field: id,
    kind: 'multi',
    values: counts.map((count, at) => ({ value: `v${String(at)}`, count })),
    more: 0,
  });
  const provider: CatalogField = { id: 'provider', kind: 'multi', label: 'Джерело' };
  const ids = (fields: readonly CatalogField[]): string[] => fields.map((one) => one.id);

  it('draws a field only while two or more of its values have rows, and never the provider', () => {
    const facets = [multi('maker', 5, 3), multi('quant', 7, 0), multi('provider', 4, 2)];
    expect(ids(offeredFields([...FIELDS, provider], facets, {}))).not.toContain('provider');
    const drawn = ids(offeredFields([field('maker'), field('quant'), provider], facets, {}));
    expect(drawn).toEqual(['maker']);
  });

  it('keeps a field that holds a chosen value, and a long one whose list leaves values out', () => {
    const facets = [multi('maker', 5), { ...multi('quant', 7), more: 9 }];
    expect(ids(offeredFields([field('maker'), field('quant')], facets, { maker: ['v0'] }))).toEqual(
      ['maker', 'quant'],
    );
  });

  it('draws a field the counts do not list (all of them before the counts arrive), and none when no field offers a choice', () => {
    expect(ids(offeredFields([field('maker'), field('quant')], [], {}))).toEqual([
      'maker',
      'quant',
    ]);
    expect(offeredFields([field('maker')], [multi('maker', 12)], {})).toEqual([]);
    expect(ids(offeredFields([field('maker')], [multi('quant', 3, 3)], {}))).toEqual(['maker']);
  });
});

describe('the source is no filter field', () => {
  const provider: CatalogField = { id: 'provider', kind: 'multi', label: 'Джерело' };
  const fields = [field('maker'), provider];

  it('makes no tag and lights no dot, and «Скинути» leaves it, while the cuts still count it', () => {
    const filters = { provider: ['local'], maker: ['Qwen'] };
    expect(filterTags(fields, filters).map((tag) => tag.field)).toEqual(['maker']);
    expect(isFiltering(fields, { provider: ['local'] })).toBe(false);
    expect(resetFilters(fields, filters)).toEqual({ provider: ['local'] });
    expect(cutCount(fields, { provider: ['local'] })).toBe(1);
    expect(cutCount(fields, filters)).toBe(2);
  });
});
