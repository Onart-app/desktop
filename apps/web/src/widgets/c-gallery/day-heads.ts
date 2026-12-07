import type { ImportSummary, TurnSummary } from '@onart/contracts';
import type { GalleryEntry, GallerySection } from './sections.ts';

/** The heading of a day: the gallery draws `dayLabel(at)` where the day begins. */
export interface DayHead {
  kind: 'day';
  /** The calendar day, `YYYY-MM-DD` in the viewer's time zone. */
  day: string;
  /** A moment of that day (its first item's), which the label is made from. */
  at: string;
}

/** What a head block of the gallery's flow holds: a request's or an upload's head, or a day's heading. */
export type GalleryHead = TurnSummary | ImportSummary | DayHead;

/** The part of a section that stands under one day heading (the plain gallery's rows break there). */
export interface DayRun {
  head: DayHead;
  entries: GalleryEntry[];
}

const two = (n: number): string => String(n).padStart(2, '0');

/** The calendar day of a moment, `YYYY-MM-DD` in the viewer's time zone; empty for a moment that is no date. */
function dayOf(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime())
    ? ''
    : `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/**
 * Whether the days run from the newest to the older ones without a return: a heading says «from here on, this day», so it holds
 * only while the list is in time order (a gallery the user ordered by hand, or a list sorted by something else, has none).
 */
function inTimeOrder(days: readonly string[]): boolean {
  return days.every((day, index) => day !== '' && (index === 0 || day <= (days[index - 1] ?? day)));
}

/** The moment a tile stands for: a frame's own, a waiting job's is now. Undefined for a frame that does not say. */
function momentOf(entry: GalleryEntry, now: Date): string | undefined {
  return entry.kind === 'frame' ? entry.at : now.toISOString();
}

/** The moment a grouped section stands for: its request's, its upload's or its note's. */
function sectionMoment(section: GallerySection): string | undefined {
  return section.turn?.createdAt ?? section.upload?.createdAt ?? section.notes[0]?.createdAt;
}

/**
 * The plain gallery's section cut at its days: one run per day, newest first, each under its heading. Null when the section is no
 * day-headed list (`days` is off, a request's or an upload's group) or when its tiles are not in time order.
 */
export function dayRuns(section: GallerySection, now: Date): DayRun[] | null {
  if (section.days !== true || section.turn !== undefined || section.upload !== undefined) {
    return null;
  }
  const moments = section.entries.map((entry) => momentOf(entry, now));
  const days = moments.map((moment) => (moment === undefined ? '' : dayOf(moment)));
  if (days.length === 0 || !inTimeOrder(days)) {
    return null;
  }
  const runs: DayRun[] = [];
  section.entries.forEach((entry, index) => {
    const day = days[index] ?? '';
    let run = runs.at(-1);
    if (run?.head.day !== day) {
      run = { head: { kind: 'day', day, at: moments[index] ?? '' }, entries: [] };
      runs.push(run);
    }
    run.entries.push(entry);
  });
  return runs;
}

/**
 * The headings of the grouped gallery: the first section of each day (by its request's, upload's or note's time) gets one, keyed by
 * the section. Empty when a section has no time or the sections are not in time order.
 */
export function sectionDays(sections: readonly GallerySection[]): Map<string, DayHead> {
  const moments = sections.map(sectionMoment);
  const days = moments.map((moment) => (moment === undefined ? '' : dayOf(moment)));
  const heads = new Map<string, DayHead>();
  if (!inTimeOrder(days)) {
    return heads;
  }
  sections.forEach((section, index) => {
    const day = days[index] ?? '';
    if (day !== days[index - 1]) {
      heads.set(section.key, { kind: 'day', day, at: moments[index] ?? '' });
    }
  });
  return heads;
}
