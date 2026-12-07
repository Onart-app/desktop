import { FACETS_SHOWN, SIZE_CLASSES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  billionsOf,
  countFacets,
  matchFilters,
  matchesNarrow,
  memoryField,
  sizeClass,
} from './facets.ts';

import type { FacetField } from './facets.ts';
import type { FitTier } from '@onart/contracts';

/** A catalog row with one value of each kind: a single value, a multi-valued list and a flag. */
interface Row {
  readonly name: string;
  readonly maker: string;
  readonly quants: readonly string[];
  readonly fit: FitTier;
  readonly adult: boolean;
}

const row = (name: string, maker: string, quants: string[], fit: FitTier): Row => ({
  name,
  maker,
  quants,
  fit,
  adult: false,
});

const GEMMA = row('Gemma 4 E4B', 'Google', ['Q4_K_M', 'Q8_0'], 'full');

const ROWS: readonly Row[] = [
  GEMMA,
  row('Gemma 4 27B', 'Google', ['Q4_K_M'], 'partial'),
  row('Qwen 3.5 4B', 'Qwen', ['Q4_K_M', 'Q6_K', 'Q8_0'], 'full'),
  row('Qwen 3.5 72B', 'Qwen', ['Q2_K'], 'none'),
  row('Llama 4 Scout', 'Meta', ['Q4_K_M', 'Q6_K'], 'unknown'),
  { ...row('Nemo Uncensored', 'Mistral', ['Q8_0'], 'full'), adult: true },
];

const FIELDS: readonly FacetField<Row>[] = [
  memoryField((r: Row) => r.fit),
  { id: 'maker', kind: 'multi', values: (r) => [r.maker] },
  { id: 'quant', kind: 'multi', values: (r) => r.quants },
  {
    id: 'adult',
    kind: 'single',
    default: 'hide',
    options: [
      { id: 'hide', test: (r) => !r.adult },
      { id: 'show', test: () => true },
      { id: 'only', test: (r) => r.adult },
    ],
  },
];

const names = (rows: readonly Row[]): string[] => rows.map((r) => r.name);
const kept = (filters: Record<string, string | string[]>): string[] =>
  names(ROWS.filter((r) => matchFilters(r, filters, FIELDS)));
const text = (r: Row): string => `${r.name} ${r.maker}`;
const QUERY = { filters: {}, narrow: '', text };
const facet = (facets: ReturnType<typeof countFacets>, field: string) => {
  const found = facets.find((f) => f.field === field);
  if (found === undefined) {
    throw new Error(`no facet ${field}`);
  }
  return found;
};
const counts = (facets: ReturnType<typeof countFacets>, field: string): [string, number][] =>
  facet(facets, field).values.map((v) => [v.value, v.count]);

describe('matchFilters', () => {
  it('reads the defaults of the single fields when nothing is chosen: VRAM and RAM, no 18+', () => {
    expect(kept({})).toEqual(['Gemma 4 E4B', 'Gemma 4 27B', 'Qwen 3.5 4B', 'Llama 4 Scout']);
  });

  it('ORs the values inside a multi field', () => {
    expect(kept({ maker: ['Google', 'Qwen'] })).toEqual([
      'Gemma 4 E4B',
      'Gemma 4 27B',
      'Qwen 3.5 4B',
    ]);
  });

  it('ANDs across fields', () => {
    expect(kept({ maker: ['Google', 'Qwen'], quant: ['Q8_0'] })).toEqual([
      'Gemma 4 E4B',
      'Qwen 3.5 4B',
    ]);
    expect(kept({ maker: ['Meta'], quant: ['Q8_0'] })).toEqual([]);
  });

  it('matches a multi-valued row when it has ANY chosen value', () => {
    expect(kept({ quant: ['Q6_K', 'Q2_K'] })).toEqual(['Qwen 3.5 4B', 'Llama 4 Scout']);
  });

  it('treats an empty list as not chosen', () => {
    expect(kept({ maker: [] })).toEqual(kept({}));
  });

  it('judges a single field by the option named, and by the default for an unknown id', () => {
    expect(kept({ memory: 'vram' })).toEqual(['Gemma 4 E4B', 'Qwen 3.5 4B', 'Llama 4 Scout']);
    expect(kept({ memory: 'all' })).toEqual([
      'Gemma 4 E4B',
      'Gemma 4 27B',
      'Qwen 3.5 4B',
      'Qwen 3.5 72B',
      'Llama 4 Scout',
    ]);
    expect(kept({ memory: 'nonsense' })).toEqual(kept({}));
    expect(kept({ adult: 'only' })).toEqual(['Nemo Uncensored']);
    expect(kept({ adult: 'show', memory: 'all' })).toHaveLength(6);
  });

  it('lets a row of unknown fit pass every memory option (no GPU reading filters nothing)', () => {
    for (const memory of ['vram', 'vram-ram', 'all']) {
      expect(kept({ memory })).toContain('Llama 4 Scout');
    }
  });

  it('nests the memory options: only VRAM within VRAM and RAM within all', () => {
    const at = (memory: string): Set<string> => new Set(kept({ memory, adult: 'show' }));
    expect([...at('vram')].every((name) => at('vram-ram').has(name))).toBe(true);
    expect([...at('vram-ram')].every((name) => at('all').has(name))).toBe(true);
    expect(at('vram').size).toBeLessThan(at('all').size);
  });

  it('leaves out the field named in `except`', () => {
    expect(matchFilters(GEMMA, { maker: ['Qwen'] }, FIELDS)).toBe(false);
    expect(matchFilters(GEMMA, { maker: ['Qwen'] }, FIELDS, 'maker')).toBe(true);
  });
});

describe('matchesNarrow', () => {
  it('folds case, accents and punctuation on both sides, and an empty text matches all', () => {
    expect(matchesNarrow('gemma-4-E4B-it-GGUF', 'GEMMA 4')).toBe(true);
    expect(matchesNarrow('Qwen 3.5', 'gemma')).toBe(false);
    expect(matchesNarrow('anything', '')).toBe(true);
    expect(matchesNarrow('anything', ' ... ')).toBe(true);
  });
});

describe('countFacets', () => {
  const all = (facets = countFacets(ROWS, QUERY, FIELDS)) => facets;

  it('answers one facet per field in the field order, with the kind of each', () => {
    const facets = all();
    expect(facets.map((f) => [f.field, f.kind])).toEqual([
      ['memory', 'single'],
      ['maker', 'multi'],
      ['quant', 'multi'],
      ['adult', 'single'],
    ]);
  });

  it('counts a multi field by value, sorted by count then value', () => {
    expect(counts(all(), 'maker')).toEqual([
      ['Google', 2],
      ['Meta', 1],
      ['Qwen', 1],
    ]);
  });

  it('counts a multi-valued row once under each of its values', () => {
    expect(counts(all(), 'quant')).toEqual([
      ['Q4_K_M', 4],
      ['Q6_K', 2],
      ['Q8_0', 2],
    ]);
  });

  it('counts a single option by its own test over the rows every other field lets through', () => {
    // The 18+ default hides Nemo; the memory options count what the OTHER fields (not memory) leave: all five non-adult rows.
    expect(counts(all(), 'memory')).toEqual([
      ['vram', 3],
      ['vram-ram', 4],
      ['all', 5],
    ]);
    // The 18+ options count with memory at its default, so the adult row (full fit) shows under «show» and «only».
    expect(counts(all(), 'adult')).toEqual([
      ['hide', 4],
      ['show', 5],
      ['only', 1],
    ]);
  });

  it('excludes the own field: choosing a maker keeps the other makers countable', () => {
    const facets = countFacets(ROWS, { ...QUERY, filters: { maker: ['Google'] } }, FIELDS);
    expect(counts(facets, 'maker')).toEqual([
      ['Google', 2],
      ['Meta', 1],
      ['Qwen', 1],
    ]);
    // ...while the other fields count only Google's rows.
    expect(counts(facets, 'quant')).toEqual([
      ['Q4_K_M', 2],
      ['Q8_0', 1],
    ]);
  });

  it('applies every other field: a quant choice narrows the makers', () => {
    const facets = countFacets(ROWS, { ...QUERY, filters: { quant: ['Q6_K'] } }, FIELDS);
    expect(counts(facets, 'maker')).toEqual([
      ['Meta', 1],
      ['Qwen', 1],
    ]);
  });

  it('applies the narrowing text to every field', () => {
    const facets = countFacets(ROWS, { ...QUERY, narrow: 'gemma' }, FIELDS);
    expect(counts(facets, 'maker')).toEqual([['Google', 2]]);
    expect(counts(facets, 'memory')).toEqual([
      ['vram', 1],
      ['vram-ram', 2],
      ['all', 2],
    ]);
  });

  it('keeps a chosen value in the list with a zero count when no row has it any more', () => {
    const facets = countFacets(
      ROWS,
      { ...QUERY, filters: { maker: ['Google', 'Mistral'], quant: ['Q2_K'] } },
      FIELDS,
    );
    // Only Qwen 72B has Q2_K and it fails the memory default, so no maker is left: the chosen ones stay, at 0.
    expect(counts(facets, 'maker')).toEqual([
      ['Google', 0],
      ['Mistral', 0],
    ]);
  });

  it('answers an empty list for a field no row has', () => {
    expect(counts(countFacets([], QUERY, FIELDS), 'maker')).toEqual([]);
    expect(counts(countFacets([], QUERY, FIELDS), 'memory')).toEqual([
      ['vram', 0],
      ['vram-ram', 0],
      ['all', 0],
    ]);
  });

  it('ignores an empty value', () => {
    const fields: FacetField<Row>[] = [{ id: 'maker', kind: 'multi', values: () => ['', 'X'] }];
    expect(counts(countFacets(ROWS, QUERY, fields), 'maker')).toEqual([['X', 6]]);
  });

  describe('a long list of values', () => {
    const many: Row[] = Array.from({ length: 12 }, (_, at) =>
      row(`Model ${String(at)}`, `Maker ${String(at).padStart(2, '0')}`, [], 'full'),
    ).concat([row('Model extra', 'Maker 00', [], 'full')]);
    const makerOnly: FacetField<Row>[] = [{ id: 'maker', kind: 'multi', values: (r) => [r.maker] }];

    it('lists the eight commonest and counts the rest as `more`', () => {
      const [maker] = countFacets(many, QUERY, makerOnly);
      expect(maker?.values).toHaveLength(FACETS_SHOWN);
      expect(maker?.values[0]).toEqual({ value: 'Maker 00', count: 2 });
      expect(maker?.more).toBe(4);
    });

    it('keeps a chosen value that falls outside the eight', () => {
      const [maker] = countFacets(many, { ...QUERY, filters: { maker: ['Maker 11'] } }, makerOnly);
      expect(maker?.values).toHaveLength(FACETS_SHOWN + 1);
      expect(maker?.values.at(-1)).toEqual({ value: 'Maker 11', count: 1 });
      expect(maker?.more).toBe(3);
    });

    it('answers one field only, still cut at eight without `all`', () => {
      const facets = countFacets(many, QUERY, makerOnly, { field: 'maker' });
      expect(facets[0]?.values).toHaveLength(FACETS_SHOWN);
      expect(countFacets(many, QUERY, [...makerOnly, ...FIELDS], { field: 'quant' })).toHaveLength(
        1,
      );
      expect(countFacets(many, QUERY, FIELDS, { field: 'nope' })).toEqual([]);
    });

    it('answers the whole list of one field when asked for it', () => {
      const facets = countFacets(many, QUERY, makerOnly, {
        field: 'maker',
        all: true,
      });
      expect(facets).toHaveLength(1);
      expect(facets[0]?.values).toHaveLength(12);
      expect(facets[0]?.more).toBe(0);
    });
  });

  it('does not change the rows or the filters it is given', () => {
    const filters = { maker: ['Google'] };
    const before = structuredClone({ rows: ROWS, filters });
    countFacets(ROWS, { ...QUERY, filters, narrow: 'a' }, FIELDS);
    expect({ rows: ROWS, filters }).toEqual(before);
  });
});

describe('memoryField', () => {
  it('lists the three ids in the select order and starts at VRAM and RAM', () => {
    const field = memoryField((r: Row) => r.fit);
    expect(field.options.map((option) => option.id)).toEqual(['vram', 'vram-ram', 'all']);
    expect(field.default).toBe('vram-ram');
    expect(field.id).toBe('memory');
  });
});

describe('sizeClass', () => {
  it('puts each number into its class: a bound belongs to the class above it', () => {
    const rows: [number, string][] = [
      [0, '<2.5B'],
      [1.5, '<2.5B'],
      [2.49, '<2.5B'],
      [2.5, '<5B'],
      [4.99, '<5B'],
      [5, '<10B'],
      [9.9, '<10B'],
      [10, '<16B'],
      [15.99, '<16B'],
      [16, '<40B'],
      [39.9, '<40B'],
      [40, '40B+'],
      [235, '40B+'],
    ];
    for (const [billions, expected] of rows) {
      expect(sizeClass(billions), `${String(billions)} billion`).toBe(expected);
    }
  });

  it('is contiguous: every class is reached and no number falls between', () => {
    const reached = new Set([0.1, 3, 7, 12, 30, 80].map(sizeClass));
    expect([...reached]).toEqual([...SIZE_CLASSES]);
  });

  it('reads a number that is not a number as the smallest class', () => {
    expect(sizeClass(Number.NaN)).toBe('<2.5B');
    expect(sizeClass(-3)).toBe('<2.5B');
  });
});

describe('billionsOf', () => {
  it.each([
    ['12B', 12],
    ['1.5B', 1.5],
    ['2,5B', 2.5],
    ['600M', 0.6],
    ['8b', 8],
    ['30B-A3B', 30],
    ['  7 B', 7],
  ])('reads %s as %s', (label, expected) => {
    expect(billionsOf(label)).toBeCloseTo(expected);
  });

  it.each([undefined, '', 'Large', 'xl', 'B12'])('has no number in %j', (label) => {
    expect(billionsOf(label)).toBeUndefined();
  });
});
