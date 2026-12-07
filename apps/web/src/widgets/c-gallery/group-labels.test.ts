import { describe, expect, it } from 'vitest';

import { f, w } from '../../shared/i18n/index.ts';
import { profileWord } from '../../shared/lib/index.ts';
import { clockTime, dayLabel, profileLabel, turnTime } from './group-labels.ts';

describe('turnTime', () => {
  const now = new Date(2026, 9, 17, 15, 0);

  it('shows the clock for today and the date with the clock for another day', () => {
    expect(turnTime(new Date(2026, 9, 17, 9, 5).toISOString(), now)).toBe('09:05');
    const other = new Date(2026, 9, 16, 14, 32);
    expect(turnTime(other.toISOString(), now)).toBe(f().dayClock(other.getTime()));
    const older = new Date(2025, 0, 2, 23, 59);
    expect(turnTime(older.toISOString(), now)).toBe(f().dayClock(older.getTime()));
  });
});

describe('profileLabel', () => {
  it('names the profile in Ukrainian with the number of frames', () => {
    const named = (profile: string): string => profileWord(profile) ?? profile;
    expect(profileLabel('standard', 4)).toBe(`${named('standard')} ×4`);
    expect(profileLabel('sketch', 1)).toBe(`${named('sketch')} ×1`);
    expect(profileLabel('detail', 2)).toBe(`${named('detail')} ×2`);
    expect(profileLabel('turbo', 3)).toBe('Turbo ×3');
  });
});

describe('dayLabel', () => {
  const now = new Date(2026, 9, 17, 15, 0);

  it('names today and yesterday, then the date, with the year only when it is another one', () => {
    const words = w().web.widgets.cGallery.day;
    expect(dayLabel(new Date(2026, 9, 17, 0, 5).toISOString(), now)).toBe(words.today);
    expect(dayLabel(new Date(2026, 9, 16, 23, 59).toISOString(), now)).toBe(words.yesterday);
    expect(dayLabel(new Date(2026, 8, 3, 12).toISOString(), now)).toBe(words.date(3, 8));
    expect(dayLabel(new Date(2025, 11, 31, 12).toISOString(), now)).toBe(
      `${words.date(31, 11)} 2025`,
    );
  });
});

describe('clockTime', () => {
  it('is the time of day alone, whichever day it is', () => {
    expect(clockTime(new Date(2026, 9, 16, 9, 5).toISOString())).toBe('09:05');
    expect(clockTime(new Date(2025, 0, 2, 23, 59).toISOString())).toBe('23:59');
  });
});
