import type { TlsLeaf, TlsRoot } from './tls-certificates.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long a root lives: devices install it once, so it outlives every leaf by years. */
export const ROOT_DAYS = 3650;

/** How long a leaf lives at most (the longest a browser's rules allow a server certificate to last). */
export const LEAF_DAYS = 398;

/** A leaf with fewer days than this left is made again at the next start. */
export const RENEW_BEFORE_DAYS = 30;

/** The names a leaf carries, one each, lower case, sorted. */
export const normalizeNames = (names: readonly string[]): string[] =>
  [...new Set(names.map((name) => name.trim().toLowerCase()).filter((name) => name !== ''))].sort();

/**
 * Whether the stored leaf must be made again: there is none, it lacks a name the studio answers to now (an address changed),
 * or it has fewer than {@link RENEW_BEFORE_DAYS} days left. A name it carries that is gone from the list does not count: no
 * device is told a new certificate for an address nobody uses.
 */
export const leafDue = (
  leaf: Pick<TlsLeaf, 'names' | 'notAfter'> | undefined,
  names: readonly string[],
  now: Date,
): boolean =>
  leaf === undefined ||
  names.some((name) => !leaf.names.includes(name)) ||
  leaf.notAfter.getTime() - now.getTime() < RENEW_BEFORE_DAYS * DAY_MS;

/**
 * Whether the root must be made again: there is none, or it ends before a leaf made now would (a root that is made again must
 * be installed again on every device, so it goes only when it has to).
 */
export const rootDue = (root: Pick<TlsRoot, 'notAfter'> | undefined, now: Date): boolean =>
  root === undefined ||
  root.notAfter.getTime() - now.getTime() < (LEAF_DAYS + RENEW_BEFORE_DAYS) * DAY_MS;
