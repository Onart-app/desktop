/**
 * What makes two looks at a process the same process: a PID alone is never enough, because
 * PIDs are reused. Pure, so core, the launcher, the shell and the agents' broker share one answer.
 */

/** The facts that name a process: its PID, start time and image path (`null` when Windows hides it). */
export interface ProcessIdentity {
  readonly pid: number;
  /** ISO-8601 instant, in any spelling `Date.parse` reads. */
  readonly startedAt: string;
  readonly exePath: string | null;
}

/** A Windows path in one comparable spelling: either slash, no trailing backslash, lower case. */
export const normalizePath = (path: string): string =>
  path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase();

/** Whether two Windows paths name the same place (case, either slash and a trailing separator do not count). */
export const sameFolder = (a: string, b: string): boolean => normalizePath(a) === normalizePath(b);

/** The same instant, however it is spelled (`…10:00:00.000Z` or `…10:00:00Z`); unparseable text must match exactly. */
export const sameInstant = (a: string, b: string): boolean => {
  const first = Date.parse(a);
  const second = Date.parse(b);
  return Number.isNaN(first) || Number.isNaN(second) ? a === b : first === second;
};

/**
 * True when `current` is still the process `recorded` described: the same PID, start time and exe.
 * The one check of "the same process" for the studio, its launcher, the test world, the shell and the
 * agents' broker.
 */
export const isSameProcess = (current: ProcessIdentity, recorded: ProcessIdentity): boolean =>
  current.pid === recorded.pid &&
  sameInstant(current.startedAt, recorded.startedAt) &&
  current.exePath !== null &&
  recorded.exePath !== null &&
  normalizePath(current.exePath) === normalizePath(recorded.exePath);
