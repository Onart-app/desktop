import { describe, expect, it } from 'vitest';

import { w } from '../../../shared/i18n/index.ts';
import { moreFiltered, toolbarChecked, toolbarMenuEntries } from './toolbar-menu.ts';
import { SLOT, splitToolbar } from './toolbar-split.ts';

import type { ToolbarControl } from './toolbar-split.ts';

const ALL: readonly ToolbarControl[] = ['vote', 'group', 'author', 'rowHeight'];

/** The room the row needs for `inline` controls and no «⋯», at the fallback sizes. */
const room = (...inline: ToolbarControl[]): number =>
  SLOT.padding + SLOT.title + inline.reduce((sum, control) => sum + SLOT.gap + SLOT[control], 0);
const MORE = SLOT.gap + SLOT.more;

describe('splitToolbar', () => {
  it('keeps every control in the row while they fit, with no «⋯»', () => {
    expect(splitToolbar(room(...ALL), ALL)).toEqual({ inline: ALL, more: [] });
    expect(splitToolbar(1600, ALL).more).toEqual([]);
  });

  it('sends the row height first, then the author, then the grouping switch, and the vote filter, the most used, last', () => {
    expect(splitToolbar(room(...ALL) - 1, ALL)).toEqual({
      inline: ['vote', 'group', 'author'],
      more: ['rowHeight'],
    });
    expect(splitToolbar(room('vote', 'group') + MORE, ALL)).toEqual({
      inline: ['vote', 'group'],
      more: ['author', 'rowHeight'],
    });
    expect(splitToolbar(room('vote', 'group') + MORE - 1, ALL)).toEqual({
      inline: ['vote'],
      more: ['group', 'author', 'rowHeight'],
    });
    expect(splitToolbar(room('vote') + MORE - 1, ALL)).toEqual({ inline: [], more: ALL });
  });

  it('never drops a control at the phone’s width: what is not in the row is in the «⋯»', () => {
    const split = splitToolbar(358, ALL, { padding: 32 });
    expect([...split.inline, ...split.more].sort()).toEqual([...ALL].sort());
    expect(split.more.length).toBeGreaterThan(0);
  });

  it('on the phone puts every control in the «⋯» at any width, the trash’s «Очистити кошик» alone staying', () => {
    expect(splitToolbar(1600, ALL, {}, true)).toEqual({ inline: [], more: ALL });
    expect(splitToolbar(1600, ['rowHeight', 'empty'], {}, true)).toEqual({
      inline: ['empty'],
      more: ['rowHeight'],
    });
  });

  it('uses the sizes the row measured of itself over the fallback, part by part', () => {
    const fits = room('vote', 'rowHeight');
    expect(splitToolbar(fits, ['vote', 'rowHeight']).more).toEqual([]);
    // a vote filter 10 px wider than the fallback no longer fits beside the slider: the slider leaves
    expect(
      splitToolbar(fits, ['vote', 'rowHeight'], { widths: { vote: SLOT.vote + 10 } }).more,
    ).toEqual(['rowHeight']);
    // the measured «⋯», gap, padding and name all count
    const wide = { widths: { more: SLOT.more + 10 } };
    expect(splitToolbar(room('vote') + MORE + 9, ALL, wide).inline).toEqual([]);
    expect(splitToolbar(room('vote') + MORE + 10, ALL, wide).inline).toEqual(['vote']);
    expect(splitToolbar(room('vote') - 8, ['vote'], { padding: SLOT.padding - 8 }).more).toEqual(
      [],
    );
    expect(splitToolbar(room('vote') - 8, ['vote']).more).toEqual(['vote']);
    expect(splitToolbar(room('vote'), ['vote'], { title: SLOT.title + 1 }).more).toEqual(['vote']);
    expect(splitToolbar(room('vote'), ['vote'], { gap: SLOT.gap + 1 }).more).toEqual(['vote']);
  });

  it('never squeezes the slider below its decided width: where 240 px do not fit it leaves for the «⋯»', () => {
    expect(SLOT.rowHeight).toBe(240);
    expect(splitToolbar(room('rowHeight'), ['rowHeight']).more).toEqual([]);
    expect(splitToolbar(room('rowHeight') - 1, ['rowHeight']).more).toEqual(['rowHeight']);
  });

  it('keeps the trash’s «Очистити кошик» in the row after the slider, and moves it under the «⋯» only when the name would be squeezed', () => {
    const trash: readonly ToolbarControl[] = ['rowHeight', 'empty'];
    expect(splitToolbar(room(...trash), trash).more).toEqual([]);
    expect(splitToolbar(room(...trash) - 1, trash)).toEqual({
      inline: ['empty'],
      more: ['rowHeight'],
    });
    expect(splitToolbar(room('empty') + MORE - 1, trash)).toEqual({ inline: [], more: trash });
  });
});

describe('the «⋯» menu of the toolbar', () => {
  const state = { filter: 'like', author: 'agent', grouped: true, rowHeight: 240 } as const;
  const words = w().web.widgets.cGallery;

  it('puts the slider first with no head, then «Кадри», «Автор», «Вид», whatever order the controls left in', () => {
    const entries = toolbarMenuEntries(['group', 'author', 'vote', 'rowHeight'], state);
    expect(entries[0]).toMatchObject({ value: 'row-height', slider: { current: 240 } });
    expect(entries[0]).not.toHaveProperty('kbd');
    expect(entries[1]).toBe('sep');
    expect(entries.filter((entry) => typeof entry !== 'string' && 'head' in entry)).toEqual([
      { head: words.vote.head },
      { head: words.author.head },
      { head: words.view.head },
    ]);
    expect(entries.filter((entry) => entry === 'sep')).toHaveLength(3);
    expect(entries.slice(-2)).toMatchObject([{ value: 'group:rows' }, { value: 'group:tiles' }]);
    expect(toolbarMenuEntries([], state)).toEqual([]);
    // a section whose controls stay in the row is not drawn
    expect(toolbarMenuEntries(['rowHeight'], state)).toMatchObject([{ value: 'row-height' }]);
    expect(toolbarMenuEntries(['group'], state)).toMatchObject([
      { head: words.view.head },
      { value: 'group:rows' },
      { value: 'group:tiles' },
    ]);
  });

  it('marks the choices that exclude each other as radios, the view’s two included; the vote rows stick together and are no radios', () => {
    const rows = toolbarMenuEntries(['vote', 'group', 'author'], state).filter(
      (entry) => typeof entry !== 'string' && 'value' in entry,
    );
    expect(rows.filter((row) => 'radio' in row && row.radio).map((row) => row.value)).toEqual([
      'author:all',
      'author:user',
      'author:agent',
      'group:rows',
      'group:tiles',
    ]);
  });

  it('chooses the state and lights the «⋯» only for a filter that left the row', () => {
    expect(toolbarChecked(state)).toEqual(['vote:like', 'author:agent', 'group:rows']);
    expect(toolbarChecked({ ...state, filter: 'not-like' })).toEqual([
      'vote:none',
      'vote:dislike',
      'author:agent',
      'group:rows',
    ]);
    expect(toolbarChecked({ ...state, grouped: false })).toContain('group:tiles');
    expect(moreFiltered(['vote'], state)).toBe(true);
    expect(moreFiltered(['group', 'rowHeight'], state)).toBe(false);
    expect(moreFiltered(['author'], { ...state, author: 'all' })).toBe(false);
  });
});
