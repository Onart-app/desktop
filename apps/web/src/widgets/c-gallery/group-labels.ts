import { f, w } from '../../shared/i18n/index.ts';
import { profileWord } from '../../shared/lib/index.ts';

const two = (n: number): string => String(n).padStart(2, '0');

/** The same calendar day, in the viewer's time zone. */
const sameDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** The time of day of a moment, `14:32` (the viewer's time zone): what a group head says under a day's heading. */
export function clockTime(iso: string): string {
  const at = new Date(iso);
  return `${two(at.getHours())}:${two(at.getMinutes())}`;
}

/** The time of a request: `14:32` today, `16 жовт., 14:32` on another day (the viewer's time zone). */
export function turnTime(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  return sameDay(at, now) ? clockTime(iso) : f().dayClock(at.getTime());
}

/** The head of an upload's group says what it holds: `Завантажено, 3 кадри`. */
export function uploadLabel(count: number): string {
  return w().web.widgets.cGallery.groupHead.uploaded(count);
}

/** A quality profile and how many frames it asked for: `Стандарт ×4` (an adapter's own profile keeps its name). */
export function profileLabel(profile: string, count: number): string {
  const name = profileWord(profile) ?? `${profile.charAt(0).toUpperCase()}${profile.slice(1)}`;
  return `${name} ×${String(count)}`;
}

/**
 * The heading of a day of the gallery: `Сьогодні`, `Вчора`, `6 листопада`, and with the year when it is not this one
 * (`6 листопада 2025`), in the viewer's time zone.
 */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  if (sameDay(at, now)) {
    return w().web.widgets.cGallery.day.today;
  }
  if (sameDay(at, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) {
    return w().web.widgets.cGallery.day.yesterday;
  }
  const date = w().web.widgets.cGallery.day.date(at.getDate(), at.getMonth());
  return at.getFullYear() === now.getFullYear() ? date : `${date} ${String(at.getFullYear())}`;
}
