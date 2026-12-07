import { describe, expect, it } from 'vitest';

import { dayRuns, sectionDays } from './day-heads.ts';

import type { GalleryEntry, GallerySection } from './sections.ts';

/** A local moment at noon, `daysAgo` days before the 17th of October. */
const at = (daysAgo: number): string => new Date(2026, 9, 17 - daysAgo, 12).toISOString();
const NOW = new Date(2026, 9, 17, 15);

const frame = (key: string, daysAgo: number | undefined): GalleryEntry =>
  ({ kind: 'frame', key, ...(daysAgo === undefined ? {} : { at: at(daysAgo) }) }) as GalleryEntry;
const pending = (key: string): GalleryEntry =>
  ({ kind: 'pending', key }) as unknown as GalleryEntry;

const plain = (entries: GalleryEntry[], days = true): GallerySection => ({
  key: 'all',
  entries,
  notes: [],
  ...(days ? { days: true as const } : {}),
});

const group = (key: string, daysAgo: number): GallerySection =>
  ({
    key,
    turn: { createdAt: at(daysAgo) },
    entries: [],
    notes: [],
  }) as unknown as GallerySection;

describe('dayRuns (the plain gallery cut at its days)', () => {
  it('cuts a list in time order at each new day, the waiting tiles under today', () => {
    const runs = dayRuns(
      plain([pending('p'), frame('a', 0), frame('b', 1), frame('c', 1), frame('d', 5)]),
      NOW,
    );

    expect(runs?.map((run) => run.entries.map((entry) => entry.key))).toEqual([
      ['p', 'a'],
      ['b', 'c'],
      ['d'],
    ]);
  });

  it('draws no heading over a list the user ordered by hand', () => {
    expect(dayRuns(plain([frame('a', 1), frame('b', 0)]), NOW)).toBeNull();
  });

  it('draws none where the view is not a project’s own, or a frame does not say when', () => {
    expect(dayRuns(plain([frame('a', 0)], false), NOW)).toBeNull();
    expect(dayRuns(plain([frame('a', undefined)]), NOW)).toBeNull();
  });
});

describe('sectionDays (the grouped gallery)', () => {
  it('draws none when the requests are not in time order', () => {
    expect(sectionDays([group('t1', 2), group('t2', 0)]).size).toBe(0);
  });
});
