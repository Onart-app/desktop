import { UNIT } from '@onart/i18n';

import { f, w } from '../i18n/index.ts';

const MIB = 1024 ** 2;

/** The label of a gigabyte, for a figure drawn apart from its unit (the memory pill's bold number): `GB`. */
export const GB_UNIT = UNIT.gb;

/**
 * A size as Explorer shows it: binary units labelled GB, no space, one decimal in the language's separator, never below «0,1GB»
 * for a file that has any bytes (`16,1GB`). `unit: false` leaves the label off the first number of a pair («7,2 з 16,1GB»).
 */
export const formatGb = (bytes: number, unit = true): string => f().gb(bytes, unit);

/** A whole number with its thousands grouped the language's way (`1 240`, a no-break space in Ukrainian), so a count never breaks across lines. */
export const groupDigits = (count: number): string => f().digits(count);

/**
 * A file's size as the info panel shows it: binary units labelled MB, no space, one decimal under 10 and a whole number above,
 * never below «0,1MB» for a file that has any bytes (`2,4MB`, `12MB`).
 */
export const formatMb = (bytes: number): string => f().mb(bytes);

/** A number as the user reads it: at most two decimals, no trailing zeros, the language's separator (`2,5`), then `unit`. */
export const formatDecimal = (value: number, unit = ''): string => f().decimal(value, unit);

/** A speed in the sizes of {@link formatMb}: `48MB/s`. */
export const formatRate = (bytesPerSecond: number): string => f().rate(bytesPerSecond);

/** A duration in whole seconds, the one spelling of the interface: the unit Latin and tight to the number (`181s`). */
export const formatSeconds = (seconds: number): string => f().seconds(seconds);

/** The unit of minutes, for a control that writes it beside its own number (a slider): `m`, tight to the number. */
export const MINUTES_UNIT = UNIT.m;

/** A duration in whole minutes, in the same form as seconds (`10m`). */
export const formatMinutes = (minutes: number): string => f().minutes(minutes);

/** A duration that may pass a minute, in the same units (`45s`, `2m`, `2m 5s`). */
export const formatDuration = (seconds: number): string => f().duration(seconds);

/** «1 файл», «2 файли», «5 файлів», «11 файлів», «21 файл». */
export const fileCount = (count: number): string => w().web.shared.lib.plural.fileCount(count);

/** How long the rest takes at `rate` bytes a second: «≈ 12m», «≈ 1h 5m», «< 1m»; null while the rate is unknown. */
export function etaText(remaining: number, rate: number | null): string | null {
  if (rate === null || rate <= 0) {
    return null;
  }
  const seconds = Math.max(0, remaining) / rate;
  if (seconds < 60) {
    return `< ${formatMinutes(1)}`;
  }
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) {
    return `≈ ${formatMinutes(minutes)}`;
  }
  const rest = minutes % 60;
  return `≈ ${f().digits(Math.floor(minutes / 60))}${UNIT.h}${rest === 0 ? '' : ` ${formatMinutes(rest)}`}`;
}

/** «14:20»: the clock of a moment (ms), 24-hour, two digits (a row of the action history). */
export const clockText = (at: number): string => f().clock(at);

/** «3 жовт.»: the day of a moment (ms), without the clock. */
export const dayText = (at: number): string => f().day(at);

/** «3 жовт., 14:20»: the day and the clock of a moment (ms), for a hint that must say when (a row of the action history). */
export const dayClockText = (at: number): string => f().dayClock(at);

/** An estimate in MiB as a file line says what the memory takes: «≈ 5,2GB». */
export const approxSize = (mb: number): string => `≈ ${formatGb(mb * MIB)}`;

/** A percent as the user reads it: whole, no space (`42%`). The one place that writes a «%» of a transfer, a load or a zoom. */
export const formatPercent = (percent: number): string => f().percent(percent);

/**
 * A size under a megabyte, as the info panel reads it: a whole number of kibibytes labelled KB with no space, at least
 * «1KB» for a file that has any bytes (`31KB`); «0KB» for none.
 */
export const formatKb = (bytes: number): string => f().kb(bytes);

/** A whole number of gigabytes with its label and no space (`12GB`): a card's memory, a drive's missing room. */
export const formatWholeGb = (gigabytes: number): string => f().wholeGb(gigabytes);

/** The free room on a drive as a fact line, «Вільно 120GB»; null when the drive did not answer. The one owner of the line's words. */
export const freeRoomLabel = (free: number | null): string | null =>
  free === null ? null : w().web.shared.lib.format.freeRoom(formatGb(free));
