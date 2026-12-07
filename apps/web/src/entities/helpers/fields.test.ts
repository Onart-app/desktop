import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { helperFacets, helperFilters, shownFields } from './fields.ts';

import type { Facet } from '@onart/contracts';

const facet = (field: string, values: [string, number][]): Facet => ({
  field,
  kind: 'multi',
  values: values.map(([value, count]) => ({ value, count })),
  more: 0,
});

describe('the «Тег» facet reads the cards’ words', () => {
  it('keeps only the tags a card words, the tags of one word as one value with the larger count, the commonest first', () => {
    const [tags] = helperFacets([
      facet('tag', [
        ['pretrained', 9],
        ['photo', 3],
        ['compression-removal', 4],
        ['jpeg', 6],
        ['made-up-tag', 20],
      ]),
    ]);
    expect(tags?.values).toEqual([
      { value: 'pretrained', count: 9 },
      // `jpeg` stands for «стиснення», the larger of the two counts
      { value: 'jpeg', count: 6 },
      { value: 'photo', count: 3 },
    ]);
  });

  it('asks for every tag of a chosen word', () => {
    expect(helperFilters({ tag: ['jpeg'] }, 'upscaler').tag).toEqual([
      'jpeg',
      'compression-removal',
    ]);
  });
});

describe('the fields the kind shown holds', () => {
  it('lists those with a value; a kind with none has no filter at all', () => {
    const held = shownFields(
      [facet('license', [['yes', 2]]), facet('scale', []), facet('tag', [['made-up-tag', 5]])],
      [
        facet('tag', [
          ['made-up-tag', 5],
          ['photo', 1],
        ]),
      ],
    );
    expect(held.map((field) => field.id)).toEqual(['license', 'tag']);
    expect(shownFields([facet('license', [])], [facet('tag', [['made-up-tag', 5]])])).toEqual([]);
  });

  it('shows every field until the counts arrive, and filters nothing by a field that is not shown', () => {
    expect(shownFields(undefined, undefined).length).toBeGreaterThan(1);
    const license = shownFields([facet('license', [['yes', 2]])], [facet('tag', [])]);
    expect(helperFilters({ license: ['yes'], scale: ['4'] }, 'cutout', license)).toEqual({
      license: ['yes'],
      kind: ['cutout'],
    });
  });
});

describe('the decoders’ «Для моделі» facet', () => {
  it('is held by a kind with a count of it, and says «Сумісні зі встановленими» first, then each installed model by its name', () => {
    const [field] = shownFields(
      [
        facet('for', [
          ['*', 2],
          ['sdxl-base', 1],
        ]),
      ],
      [facet('tag', [])],
      [{ id: 'sdxl-base', name: 'SDXL Base' }],
    );
    const { decoder } = w().web.entities.helpers;
    expect(field).toMatchObject({ id: 'for', label: decoder.forLabel, order: ['*'] });
    expect(field?.words).toEqual({ '*': decoder.forAny, 'sdxl-base': 'SDXL Base' });
    // a kind whose rows have no fit holds no such field
    expect(shownFields([facet('for', [])], [facet('tag', [])], [])).toEqual([]);
  });
});
