const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

/**
 * The units of sizes and durations the interface writes: Latin in both languages and tight to the number (`16,1GB`, `2m 5s`),
 * the one spelling of the studio. They are not words to translate.
 */
export const UNIT = { gb: 'GB', mb: 'MB', kb: 'KB', s: 's', m: 'm', h: 'h' } as const;

/** What one locale writes: every number and date of the interface goes through it, never through `toFixed` or a regex. */
export interface Format {
  /** A size as Explorer shows it: binary units, one decimal, never below 0.1 for a file with bytes (`16,1GB`). `unit: false` leaves the label off. */
  gb: (bytes: number, unit?: boolean) => string;
  /** A file's size: one decimal under 10, whole above, never below 0.1 for a file with bytes (`2,4MB`, `12MB`). */
  mb: (bytes: number) => string;
  /** A size under a megabyte in whole kibibytes (`31KB`), at least `1KB` for a file with bytes. */
  kb: (bytes: number) => string;
  /** A whole number of gigabytes with its label (`12GB`). */
  wholeGb: (gigabytes: number) => string;
  /** A speed in the sizes of `mb` (`48MB/s`). */
  rate: (bytesPerSecond: number) => string;
  /** Exactly one or two decimals, the locale's separator (`6,1`, `0,75`): a figure that keeps its width. */
  fixed: (value: number, digits: 1 | 2) => string;
  /** At most two decimals, no trailing zeros, the locale's separator, then `unit`. */
  decimal: (value: number, unit?: string) => string;
  /** A whole number with its thousands grouped the locale's way (a no-break space in Ukrainian). */
  digits: (count: number) => string;
  /** A large count short (`1,2K`, `3,4M`): one decimal at most. */
  compact: (count: number) => string;
  /** A whole number of seconds (`181s`). */
  seconds: (seconds: number) => string;
  /** A whole number of minutes (`10m`). */
  minutes: (minutes: number) => string;
  /** A duration that may pass a minute (`45s`, `2m`, `2m 5s`). */
  duration: (seconds: number) => string;
  /** A percent, whole, no space (`42%`). */
  percent: (percent: number) => string;
  /** The day of a moment (ms), without the clock (`3 жовт.`, `3 Oct`). */
  day: (at: number) => string;
  /** The clock of a moment (ms), 24-hour, two digits (`14:20`). */
  clock: (at: number) => string;
  /** The day and the clock of a moment (ms). */
  dayClock: (at: number) => string;
  /** The day and the clock as digits, for a row short of room (`18.10, 14:21`). */
  shortDayClock: (at: number) => string;
  /** Items as a sentence part, joined by the language's «and» (`a, b і c`). */
  list: (items: readonly string[]) => string;
  /** A release day read as UTC, short, with the year (`3 жовт. 2026`, `3 Oct 2026`): a card's date column. */
  releaseShort: (at: number) => string;
  /** A release day read as UTC, in full (`3 жовтня 2026 р.`, `3 October 2026`): its tooltip. */
  releaseLong: (at: number) => string;
  /** A release day read as UTC, the day and the month in full, no year (`8 грудня`, `December 8`): the update window's facts. */
  releaseDay: (at: number) => string;
  /** Sorts names the language's way. */
  collator: Intl.Collator;
}

/** The short, the long and the day-and-month release-day formatters of `locale`, all reading the day as UTC. */
function releaseFormats(
  locale: string,
): Pick<Format, 'releaseShort' | 'releaseLong' | 'releaseDay'> {
  const short = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const long = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
  const day = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  return {
    // Ukrainian's year carries «р.», which takes the room of a column: «3 жовт. 2026»
    releaseShort: (at) => short.format(at).replace(/\s*р\.$/, ''),
    releaseLong: (at) => long.format(at),
    releaseDay: (at) => day.format(at),
  };
}

/** The formatters of `locale` (a BCP 47 tag: the language's base, or the device's own tag of that base). */
export function makeFormat(locale: string): Format {
  const plain = (digits: number): Intl.NumberFormat =>
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: false,
    });
  const [whole, one, two] = [plain(0), plain(1), plain(2)];
  const upToTwo = new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false });
  const grouped = new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: true });
  const compactNumber = new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const dayOf = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const clockOf = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const shortDayClockOf = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const listOf = new Intl.ListFormat(locale, { type: 'conjunction', style: 'long' });

  const seconds = (value: number): string => `${whole.format(Math.round(value))}${UNIT.s}`;
  const minutes = (value: number): string => `${whole.format(value)}${UNIT.m}`;
  const mb = (bytes: number): string => {
    if (bytes <= 0) {
      return `0${UNIT.mb}`;
    }
    const size = bytes / MIB;
    const tenths = Math.max(1, Math.round(size * 10));
    return tenths >= 100
      ? `${whole.format(Math.round(size))}${UNIT.mb}`
      : `${one.format(tenths / 10)}${UNIT.mb}`;
  };
  const clock = (at: number): string => clockOf.format(new Date(at));
  const day = (at: number): string => dayOf.format(new Date(at));

  return {
    gb: (bytes, unit = true) => {
      const tenths = bytes <= 0 ? 0 : Math.max(1, Math.round((bytes / GIB) * 10));
      const text = (tenths === 0 ? whole : one).format(tenths / 10);
      return unit ? `${text}${UNIT.gb}` : text;
    },
    mb,
    kb: (bytes) =>
      `${whole.format(bytes <= 0 ? 0 : Math.max(1, Math.round(bytes / 1024)))}${UNIT.kb}`,
    wholeGb: (gigabytes) => `${whole.format(Math.round(gigabytes))}${UNIT.gb}`,
    rate: (bytesPerSecond) => `${mb(bytesPerSecond)}/${UNIT.s}`,
    fixed: (value, digits) => (digits === 1 ? one : two).format(value),
    decimal: (value, unit = '') => `${upToTwo.format(Number(value.toFixed(2)))}${unit}`,
    digits: (count) => grouped.format(Math.round(count)),
    compact: (count) => compactNumber.format(count),
    seconds,
    minutes,
    duration: (total) => {
      const whole60 = Math.round(total);
      const min = Math.floor(whole60 / 60);
      const rest = whole60 % 60;
      if (min === 0) {
        return seconds(whole60);
      }
      return `${minutes(min)}${rest === 0 ? '' : ` ${seconds(rest)}`}`;
    },
    percent: (percent) => `${whole.format(Math.round(percent))}%`,
    day,
    clock,
    dayClock: (at) => `${day(at)}, ${clock(at)}`,
    shortDayClock: (at) => shortDayClockOf.format(at),
    list: (items) => listOf.format(items),
    ...releaseFormats(locale),
    collator: new Intl.Collator(locale),
  };
}
