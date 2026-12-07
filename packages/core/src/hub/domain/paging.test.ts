import { describe, expect, it } from 'vitest';

import { foldText, pageOf, timeOf } from './paging.ts';

describe('foldText', () => {
  it('drops accents, punctuation and case', () => {
    expect(foldText('Gemma-4 Éé_it')).toBe('gemma4eeit');
    expect(foldText('  ...  ')).toBe('');
  });
});

describe('timeOf', () => {
  it('reads an ISO time, and a missing or broken one as the oldest', () => {
    expect(timeOf('2026-10-10T10:00:00.000Z')).toBe(Date.parse('2026-10-10T10:00:00.000Z'));
    expect(timeOf(undefined)).toBe(0);
    expect(timeOf('not a date')).toBe(0);
  });
});

describe('pageOf', () => {
  const rows = Array.from({ length: 5 }, (_, at) => `r${String(at)}`);

  it('cuts the first page and names the cursor of the next', () => {
    const page = pageOf(rows, undefined, 2);
    expect(page.items).toEqual(['r0', 'r1']);
    expect(page).toMatchObject({ total: 5, next: 2 });
  });

  it('ends with a null cursor on the last page, whole or short', () => {
    expect(pageOf(rows, 4, 2)).toMatchObject({ total: 5, next: null });
    expect(pageOf(rows, 4, 2).items).toHaveLength(1);
    expect(pageOf(rows, 3, 2).next).toBeNull();
    expect(pageOf(rows, 0, 5).next).toBeNull();
  });

  it('answers an empty last page for a cursor past the end, and for an empty list', () => {
    expect(pageOf(rows, 50, 10)).toEqual({ items: [], total: 5, next: null, hidden: 0 });
    expect(pageOf([], undefined, 50)).toEqual({ items: [], total: 0, next: null, hidden: 0 });
  });
});
