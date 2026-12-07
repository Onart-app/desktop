import { describe, expect, it } from 'vitest';

import {
  dragRunOf,
  isAction,
  itemsOf,
  metaParts,
  nextIndex,
  placeOfDrop,
  reorderedRun,
  shiftedEntries,
  tidyEntries,
  typeAhead,
} from './menu-model.ts';

import type { MenuEntry } from './menu-model.ts';
import { typedKeys } from '../../../testing/typed-keys.ts';

const ENTRIES: MenuEntry[] = [
  { head: 'Група' },
  { value: 'a', label: 'Альфа', meta: ['1', '2'] },
  'sep',
  { value: 'b', label: 'Бета', action: true },
  { value: 'c', label: 'Браво' },
];

describe('shiftedEntries', () => {
  const row: MenuEntry = {
    value: 'trash',
    label: 'У кошик',
    icon: 'trash',
    kbd: typedKeys('Del'),
    shifted: {
      label: 'Delete for good',
      kbd: typedKeys('Shift+Del'),
      icon: 'delete-forever',
      danger: true,
    },
  };

  it('leaves the entries as they are while Shift is up', () => {
    expect(shiftedEntries([row], false)).toEqual([row]);
  });

  it('gives a row its other form: words, keycaps, icon and red', () => {
    expect(shiftedEntries([row], true)).toEqual([
      {
        value: 'trash',
        label: 'Delete for good',
        icon: 'delete-forever',
        kbd: typedKeys('Shift+Del'),
        danger: true,
      },
    ]);
  });

  it('keeps the row’s icon when the other form names none, and drops the keycaps when it has none', () => {
    const bare: MenuEntry = {
      ...row,
      shifted: { label: 'Delete for good', danger: true },
    };
    const [shifted] = shiftedEntries([bare], true);
    expect(shifted).toMatchObject({ icon: 'trash', label: 'Delete for good' });
    expect(shifted).not.toHaveProperty('kbd');
  });
});

describe('menu model', () => {
  it('tidies dividers: none at the ends, no doubles, none around an empty head', () => {
    const a = { value: 'a', label: 'A' };
    const b = { value: 'b', label: 'B' };
    expect(tidyEntries(['sep', a, 'sep', 'sep', b, 'sep'])).toEqual([a, 'sep', b]);
    expect(tidyEntries([a, 'sep', { head: 'Empty' }, 'sep', b])).toEqual([a, 'sep', b]);
    expect(tidyEntries([a, 'sep', { head: 'Empty' }])).toEqual([a]);
    expect(tidyEntries([{ head: 'H' }, a])).toEqual([{ head: 'H' }, a]);
    // a note is the empty list's words: it stays with no row after it
    const note = { head: 'Немає зʼєднання', note: true };
    expect(tidyEntries([a, 'sep', note])).toEqual([a, 'sep', note]);
    expect(tidyEntries(['sep', note, 'sep', b])).toEqual([note, 'sep', b]);
  });

  it('lists the pickable rows only', () => {
    expect(itemsOf(ENTRIES).map((item) => item.value)).toEqual(['a', 'b', 'c']);
  });

  it('knows action rows: every row of an action menu, or a flagged one', () => {
    const [a, b] = itemsOf(ENTRIES);
    expect(a && isAction(a, 'single')).toBe(false);
    expect(a && isAction(a, 'action')).toBe(true);
    expect(b && isAction(b, 'single')).toBe(true);
  });

  it('splits the meta into parts', () => {
    const [a, , c] = itemsOf(ENTRIES);
    expect(a && metaParts(a)).toEqual(['1', '2']);
    expect(c && metaParts(c)).toEqual([]);
    expect(metaParts({ value: 'x', label: 'X', meta: '12GB' })).toEqual(['12GB']);
  });

  it('moves the highlight with wrapping at both ends', () => {
    expect(nextIndex(3, -1, 'down')).toBe(0);
    expect(nextIndex(3, 2, 'down')).toBe(0);
    expect(nextIndex(3, 0, 'up')).toBe(2);
    expect(nextIndex(3, -1, 'up')).toBe(2);
    expect(nextIndex(3, 1, 'home')).toBe(0);
    expect(nextIndex(3, 1, 'end')).toBe(2);
    expect(nextIndex(0, -1, 'down')).toBe(-1);
  });

  it('jumps by typed letters, cycling on a repeated one', () => {
    const labels = ['Alpha', 'Beta', 'Bravo'];
    expect(typeAhead(labels, -1, 'b')).toBe(1);
    expect(typeAhead(labels, 1, 'b')).toBe(2);
    expect(typeAhead(labels, 2, 'b')).toBe(1);
    expect(typeAhead(labels, -1, 'br')).toBe(2);
    expect(typeAhead(labels, -1, 'z')).toBe(-1);
    expect(typeAhead(labels, -1, '')).toBe(-1);
  });
});

describe('the drag of a run of rows', () => {
  const drag = () => Promise.resolve(true);
  const rows: MenuEntry[] = [
    { value: 'new', label: 'Новий' },
    'sep',
    { value: 'a', label: 'А', drag },
    { value: 'b', label: 'Б', drag },
    { value: 'c', label: 'В', drag },
    'sep',
    { value: 'x', label: 'Х', drag },
    { value: 'y', label: 'У', drag },
  ];
  const values = (entries: readonly MenuEntry[]): string[] =>
    entries.flatMap((entry) =>
      typeof entry === 'string' || !('value' in entry) ? [] : [entry.value],
    );

  it('keeps a drag inside the run its row stands in: a divider ends it', () => {
    expect(dragRunOf(rows, 'b')).toEqual(['a', 'b', 'c']);
    expect(dragRunOf(rows, 'y')).toEqual(['x', 'y']);
    expect(dragRunOf(rows, 'new')).toEqual([]);
  });

  it('draws the run in the order the pointer put it in and leaves the rest where it was', () => {
    expect(values(reorderedRun(rows, ['c', 'a', 'b']))).toEqual(['new', 'c', 'a', 'b', 'x', 'y']);
  });

  it('names the place a drop is: before the row that follows, else after the one before; none where it started', () => {
    expect(placeOfDrop(['a', 'b', 'c'], ['b', 'a', 'c'], 'b')).toEqual({ before: 'a' });
    expect(placeOfDrop(['a', 'b', 'c'], ['a', 'c', 'b'], 'b')).toEqual({ after: 'c' });
    expect(placeOfDrop(['a', 'b', 'c'], ['a', 'b', 'c'], 'b')).toBeUndefined();
  });
});
