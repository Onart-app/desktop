import { newerRelease } from './newer-release.ts';

import type { FeedRelease } from './release.ts';
import type { UpdateProblem, UpdateRelease } from '@onart/contracts';

/** What the feed's answer made of a check: it read the repository (a newer release or none), or it could not tell (and may keep the earlier knowledge). */
export type Verdict =
  | { readonly kind: 'read'; readonly available: UpdateRelease | null }
  | { readonly kind: 'problem'; readonly problem: UpdateProblem; readonly keep: boolean };

/** What the feed said, as the check reads it (the port's `FeedAnswer`). */
export type Answer =
  | { readonly kind: 'release'; readonly release: FeedRelease }
  | { readonly kind: 'not-found' | 'unreachable' };

/** What the studio knows of releases: the time of the last good check, the newer release it found, and why the last check could not tell. */
export interface Known {
  readonly checkedAt: string | null;
  readonly available: UpdateRelease | null;
  readonly problem: UpdateProblem | null;
}

/** Nothing known yet (or the source changed). */
export const NOTHING_KNOWN: Known = { checkedAt: null, available: null, problem: null };

/**
 * What is known after a verdict at time `now` (ISO): a read answer replaces everything and stamps the time; a problem names itself and
 * keeps the newer release and the time of the last good check only when the verdict says the earlier knowledge still holds (offline).
 */
export const settled = (known: Known, verdict: Verdict, now: string): Known =>
  verdict.kind === 'read'
    ? { checkedAt: now, available: verdict.available, problem: null }
    : { ...known, available: verdict.keep ? known.available : null, problem: verdict.problem };

/** The verdict of a feed's answer: a release is read, «not found» drops what was known, anything else is offline and keeps it. */
export const verdictOf = (answer: Answer, running: string): Verdict => {
  switch (answer.kind) {
    case 'release':
      return { kind: 'read', available: newerRelease(running, answer.release) ?? null };
    case 'not-found':
      return { kind: 'problem', problem: 'not-found', keep: false };
    default:
      return { kind: 'problem', problem: 'offline', keep: true };
  }
};
