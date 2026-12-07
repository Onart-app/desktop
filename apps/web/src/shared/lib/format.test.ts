import { describe, expect, it } from 'vitest';

import { f } from '../i18n/index.ts';
import {
  clockText,
  dayClockText,
  dayText,
  etaText,
  fileCount,
  formatDuration,
  formatGb,
  formatMinutes,
  formatMb,
  formatRate,
  formatSeconds,
  groupDigits,
} from './format.ts';

const GIB = 1024 ** 3;

describe('formatGb', () => {
  it('writes binary gigabytes with one decimal and a comma', () => {
    expect(formatGb(16.1 * GIB)).toBe('16,1GB');
    expect(formatGb(18.2 * GIB, false)).toBe('18,2');
    expect(formatGb(0)).toBe('0GB');
  });

  it('never shows less than 0,1 for a file that has bytes', () => {
    expect(formatGb(1)).toBe('0,1GB');
  });
});

describe('groupDigits', () => {
  it('splits thousands with a no-break space', () => {
    expect(groupDigits(1240)).toBe('1 240');
    expect(groupDigits(999)).toBe('999');
    expect(groupDigits(1234567)).toBe('1 234 567');
  });
});

describe('formatMb', () => {
  const MIB = 1024 ** 2;

  it('writes binary megabytes: one decimal under 10, whole above', () => {
    expect(formatMb(2.4 * MIB)).toBe('2,4MB');
    expect(formatMb(12.4 * MIB)).toBe('12MB');
    expect(formatMb(9.99 * MIB)).toBe('10MB');
  });

  it('never shows less than 0,1 for a file that has bytes', () => {
    expect(formatMb(1)).toBe('0,1MB');
    expect(formatMb(0)).toBe('0MB');
  });
});

describe('fileCount', () => {
  it('counts files in the nominative', () => {
    // the noun's form by the number, whatever the word: 21 goes with 1, 4 with 2, the teens and 25 with 5
    const noun = (n: number): string => fileCount(n).replace(String(n), '').trim();
    expect(new Set([noun(1), noun(2), noun(5)]).size).toBe(3);
    expect([noun(21)]).toEqual([noun(1)]);
    expect([noun(4)]).toEqual([noun(2)]);
    expect([noun(11), noun(12), noun(25)]).toEqual([noun(5), noun(5), noun(5)]);
  });
});

describe('etaText', () => {
  it('rounds up to whole minutes', () => {
    expect(etaText(9 * GIB, 12 * 1024 ** 2)).toBe('≈ 13m');
    expect(etaText(100 * 1024 ** 2, 10 * 1024 ** 2)).toBe('< 1m');
  });

  it('goes to hours past 59 minutes', () => {
    expect(etaText(3600 * 1024, 1024)).toBe('≈ 1h');
    expect(etaText(3900 * 1024, 1024)).toBe('≈ 1h 5m');
  });

  it('says nothing while the rate is unknown or zero', () => {
    expect(etaText(GIB, null)).toBeNull();
    expect(etaText(GIB, 0)).toBeNull();
  });
});

describe('formatRate', () => {
  it('is a size a second, in the sizes of formatMb', () => {
    expect(formatRate(48 * 1024 ** 2)).toBe('48MB/s');
    expect(formatRate(2.4 * 1024 ** 2)).toBe('2,4MB/s');
    expect(formatRate(0)).toBe('0MB/s');
  });
});

describe('clockText and dayClockText', () => {
  it('write the clock in 24 hours and the day before it', () => {
    const at = new Date(2026, 9, 3, 14, 20).getTime();
    expect(clockText(at)).toBe('14:20');
    expect(dayText(at)).toBe(f().day(at));
    expect(dayClockText(at)).toBe(f().dayClock(at));
    expect(dayClockText(at).endsWith(`, ${clockText(at)}`)).toBe(true);
  });
});

describe('formatSeconds', () => {
  it('writes whole seconds with the Latin unit tight to the number', () => {
    expect(formatSeconds(181)).toBe('181s');
    expect(formatSeconds(0)).toBe('0s');
    expect(formatSeconds(7.6)).toBe('8s');
  });
});

describe('formatDuration', () => {
  it('keeps seconds under a minute and adds minutes in the same units', () => {
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(120)).toBe('2m');
    expect(formatDuration(125)).toBe('2m 5s');
  });
});

describe('formatMinutes', () => {
  it('writes minutes in the form of seconds: the unit Latin and tight to the number', () => {
    expect(formatMinutes(10)).toBe('10m');
    expect(formatMinutes(30)).toBe('30m');
  });
});
