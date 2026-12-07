import { describe, expect, it } from 'vitest';

import { filterKeyAction } from './filter-keys.ts';

import type { FilterKeyContext } from './filter-keys.ts';

const ctx = (key: string, over: Partial<FilterKeyContext> = {}): FilterKeyContext => ({
  key,
  pane: 'fields',
  typing: false,
  hasText: false,
  phone: false,
  drilled: false,
  onRow: true,
  undrawn: false,
  onLast: false,
  ...over,
});

describe('the filter popover’s keys', () => {
  it('moves along a pane with ↑ ↓ and to its ends with Home and End', () => {
    expect(filterKeyAction(ctx('ArrowDown'))).toEqual({ kind: 'move', by: 1 });
    expect(filterKeyAction(ctx('ArrowUp'))).toEqual({ kind: 'move', by: -1 });
    expect(filterKeyAction(ctx('Home'))).toEqual({ kind: 'move', by: -Infinity });
    expect(filterKeyAction(ctx('End'))).toEqual({ kind: 'move', by: Infinity });
  });

  it('brings the next page with ↓ on the last drawn value, and all of them with End', () => {
    const long = { pane: 'values', undrawn: true } as const;
    expect(filterKeyAction(ctx('ArrowDown', { ...long, onLast: true }))).toEqual({
      kind: 'move',
      by: 1,
      draw: 'page',
    });
    // not on the last row: an ordinary step
    expect(filterKeyAction(ctx('ArrowDown', long))).toEqual({ kind: 'move', by: 1 });
    expect(filterKeyAction(ctx('End', long))).toEqual({ kind: 'move', by: Infinity, draw: 'all' });
    // a list drawn whole, the fields pane and the search field’s caret bring nothing
    expect(filterKeyAction(ctx('End', { pane: 'values', onLast: true }))).toEqual({
      kind: 'move',
      by: Infinity,
    });
    expect(filterKeyAction(ctx('End', { pane: 'fields', undrawn: true }))).toEqual({
      kind: 'move',
      by: Infinity,
    });
    expect(filterKeyAction(ctx('End', { ...long, typing: true }))).toBeNull();
  });

  it('leaves Home and End to the caret of the search field, but not ↑ ↓', () => {
    expect(filterKeyAction(ctx('Home', { pane: 'values', typing: true }))).toBeNull();
    expect(filterKeyAction(ctx('End', { pane: 'values', typing: true }))).toBeNull();
    expect(filterKeyAction(ctx('ArrowDown', { pane: 'values', typing: true }))).toEqual({
      kind: 'move',
      by: 1,
    });
  });

  it('goes between the panes with → and ←', () => {
    expect(filterKeyAction(ctx('ArrowRight'))).toEqual({ kind: 'to-values' });
    expect(filterKeyAction(ctx('ArrowRight', { pane: 'values' }))).toBeNull();
    expect(filterKeyAction(ctx('ArrowLeft', { pane: 'values' }))).toEqual({ kind: 'to-fields' });
    expect(filterKeyAction(ctx('ArrowLeft'))).toBeNull();
    // the search field keeps its caret
    expect(filterKeyAction(ctx('ArrowLeft', { pane: 'values', typing: true }))).toBeNull();
  });

  it('presses a row with Space or Enter, never in the search field', () => {
    expect(filterKeyAction(ctx(' ', { pane: 'values' }))).toEqual({ kind: 'press' });
    expect(filterKeyAction(ctx('Enter', { pane: 'values' }))).toEqual({ kind: 'press' });
    expect(filterKeyAction(ctx(' ', { pane: 'values', typing: true, onRow: false }))).toBeNull();
    expect(filterKeyAction(ctx('Enter', { onRow: false }))).toBeNull();
  });

  it('is «Назад» on the phone: ← from the values, Esc inside a field; the fields’ → is the press', () => {
    const phone = { phone: true };
    expect(filterKeyAction(ctx('ArrowLeft', { ...phone, pane: 'values', drilled: true }))).toEqual({
      kind: 'back',
    });
    expect(filterKeyAction(ctx('Escape', { ...phone, pane: 'values', drilled: true }))).toEqual({
      kind: 'back',
    });
    // on the list of fields Esc closes (not the table’s), and on a PC Esc is never «Назад»
    expect(filterKeyAction(ctx('Escape', phone))).toBeNull();
    expect(filterKeyAction(ctx('Escape', { pane: 'values' }))).toBeNull();
    expect(filterKeyAction(ctx('ArrowRight', phone))).toBeNull();
  });

  it('clears the search text with Esc before anything closes', () => {
    const typed = { pane: 'values', typing: true, onRow: false, hasText: true } as const;
    expect(filterKeyAction(ctx('Escape', typed))).toEqual({ kind: 'clear-search' });
    // on the phone the typed text goes before «Назад» too
    expect(filterKeyAction(ctx('Escape', { ...typed, phone: true, drilled: true }))).toEqual({
      kind: 'clear-search',
    });
    // an empty field keeps today’s close
    expect(filterKeyAction(ctx('Escape', { ...typed, hasText: false }))).toBeNull();
  });

  it('leaves every other key alone', () => {
    for (const key of ['a', 'Tab', 'Backspace', 'PageDown']) {
      expect(filterKeyAction(ctx(key)), key).toBeNull();
    }
  });
});
