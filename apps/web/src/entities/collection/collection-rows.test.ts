import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeCollection } from '../../testing/fake-collections.ts';
import { FOOT_COLLECTIONS, footRows, newCollectionName } from './collection-rows.ts';

const made = (count: number) =>
  Array.from({ length: count }, (_, i) => fakeCollection(`Collection ${String(i + 1)}`));

describe('footRows', () => {
  it('draws every collection while they fit', () => {
    const list = made(FOOT_COLLECTIONS);
    expect(footRows(list, [])).toEqual({ shown: list, rest: [] });
  });

  it('keeps the first rows and puts the rest behind «Ще N…»', () => {
    const list = made(7);
    const { shown, rest } = footRows(list, []);
    expect(shown).toEqual(list.slice(0, FOOT_COLLECTIONS));
    expect(rest).toEqual(list.slice(FOOT_COLLECTIONS));
  });

  it('never hides the open collection or the one being named: it takes the last row that is not kept, in the made order', () => {
    const list = made(7);
    const open = list[6];
    const naming = list[5];
    const { shown, rest } = footRows(list, [open?.id ?? null, naming?.id ?? null]);
    expect(shown.map((one) => one.name)).toEqual([
      'Collection 1',
      'Collection 2',
      'Collection 6',
      'Collection 7',
    ]);
    expect(rest).toHaveLength(3);
  });
});

describe('newCollectionName', () => {
  it('is the first free «Нова добірка», in any letter case', () => {
    const base = w().web.entities.collection.newName;
    expect(newCollectionName([])).toBe(base);
    expect(newCollectionName([base, `${base.toLowerCase()} 2`])).toBe(`${base} 3`);
  });
});
