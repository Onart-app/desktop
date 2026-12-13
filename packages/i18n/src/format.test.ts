import { describe, expect, it } from 'vitest';

import { makeFormat } from './format.ts';

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;
const NBSP = ' ';

describe('makeFormat: the same figure in each language', () => {
  const uk = makeFormat('uk');
  const en = makeFormat('en');

  it('writes sizes with the language decimal separator and the Latin unit tight to the number', () => {
    expect([uk.gb(16.1 * GIB), uk.mb(2.4 * MIB), uk.rate(48 * MIB)]).toEqual([
      '16,1GB',
      '2,4MB',
      '48MB/s',
    ]);
    expect([en.gb(16.1 * GIB), en.mb(2.4 * MIB), en.rate(2.4 * MIB)]).toEqual([
      '16.1GB',
      '2.4MB',
      '2.4MB/s',
    ]);
  });

  it('never shows less than a tenth for a file that has bytes, and nothing for none', () => {
    expect([uk.gb(1), uk.gb(0), uk.mb(1), uk.kb(1)]).toEqual(['0,1GB', '0GB', '0,1MB', '1KB']);
  });

  it('groups thousands the language way: a no-break space in Ukrainian, a comma in English', () => {
    expect(uk.digits(1234567)).toBe(`1${NBSP}234${NBSP}567`);
    expect(en.digits(1234567)).toBe('1,234,567');
    expect(uk.digits(999)).toBe('999');
  });

  it('writes decimals without trailing zeros and durations in minutes and seconds', () => {
    expect([uk.decimal(2.5, 'x'), en.decimal(2.5, 'x'), uk.decimal(3)]).toEqual([
      '2,5x',
      '2.5x',
      '3',
    ]);
    expect([uk.fixed(6.1, 1), en.fixed(6.1, 1), uk.fixed(0, 1), en.fixed(0.75, 2)]).toEqual([
      '6,1',
      '6.1',
      '0,0',
      '0.75',
    ]);
    expect([uk.duration(45), uk.duration(120), en.duration(125)]).toEqual(['45s', '2m', '2m 5s']);
  });

  it('writes the day and the clock of a moment, 24-hour, in the language', () => {
    const at = new Date(2026, 9, 3, 0, 5).getTime();
    expect(uk.dayClock(at)).toBe('3 жовт., 00:05');
    expect(en.dayClock(at)).toBe('Oct 3, 00:05');
  });

  it('writes the day and the clock as digits for a row short of room', () => {
    const at = new Date(2026, 9, 18, 14, 21).getTime();
    expect(uk.shortDayClock(at)).toBe('18.10, 14:21');
    expect(en.shortDayClock(at)).toMatch(/^10\/18, 14:21$/);
  });

  it('writes a release day as UTC, short without the Ukrainian «р.» and long in full', () => {
    const at = Date.parse('2026-10-03T23:30:00Z');
    expect([uk.releaseShort(at), uk.releaseLong(at)]).toEqual(['3 жовт. 2026', '3 жовтня 2026 р.']);
    expect([en.releaseShort(at), en.releaseLong(at)]).toEqual(['Oct 3, 2026', 'October 3, 2026']);
    expect([uk.releaseDay(at), en.releaseDay(at)]).toEqual(['3 жовтня', 'October 3']);
  });

  it('keeps the device region of a locale whose language matches (en-GB writes the day first)', () => {
    const at = new Date(2026, 9, 3, 14, 20).getTime();
    expect(makeFormat('en-GB').day(at)).toBe('3 Oct');
  });

  it('joins a list with the language «and» and sorts names its own way', () => {
    expect([uk.list(['a', 'b', 'c']), en.list(['a', 'b', 'c'])]).toEqual([
      'a, b і c',
      'a, b, and c',
    ]);
    expect(['б', 'а', 'в'].toSorted(uk.collator.compare)).toEqual(['а', 'б', 'в']);
  });
});
