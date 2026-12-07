/**
 * The list of today's faults of the test-lint rules: file (from the repo root) → rule → count. A file that is not in it starts at
 * zero; a higher count fails; a lower one passes and asks for a rewrite, which only `scripts/checks/test-lint.ts --write` does,
 * and only downwards.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The repo (or worktree) root: this file sits in `scripts/checks/test-lint`. */
export const REPO_ROOT = join(import.meta.dirname, '..', '..', '..');

/** Where the list lives, from the repo root. */
export const BASELINE_PATH = 'scripts/checks/test-lint-baseline.json';

/** Counts by rule name, for one file. */
export type RuleCounts = Readonly<Record<string, number>>;

/** Declared counts by file, as `test-lint-baseline.json` holds them. */
export type Baseline = Readonly<Record<string, RuleCounts>>;

/** The command that rewrites the list to today's lower counts. */
export const REWRITE_COMMAND = 'node scripts/checks/test-lint.ts --write';

/** Where a count stands against what the list allows: `higher` fails; `lower` passes and asks for a rewrite; `same` is quiet. */
export const standing = (count: number, allowed: number): 'higher' | 'lower' | 'same' => {
  if (count > allowed) return 'higher';
  return count < allowed ? 'lower' : 'same';
};

let fileBaseline: Baseline | undefined;

/** The list file, read once per process. */
export const readBaseline = (): Baseline => {
  fileBaseline ??= JSON.parse(readFileSync(join(REPO_ROOT, BASELINE_PATH), 'utf8')) as Baseline;
  return fileBaseline;
};

/** What a rewrite makes of the old list and today's counts. */
export interface Rewrite {
  /** The list to write: today's counts, no zeros, files and rules in order. */
  readonly next: Baseline;
  /** `file (rule)` entries that are new or above their old count. */
  readonly refused: readonly string[];
  /** `file (rule)` entries whose count fell (or went away). */
  readonly lowered: readonly string[];
}

const pairs = (baseline: Baseline | undefined): [string, string, number][] =>
  Object.entries(baseline ?? {}).flatMap(([file, rules]) =>
    Object.entries(rules).map(([rule, count]): [string, string, number] => [file, rule, count]),
  );

/** Today's `counts` against the `old` list (`undefined`: none yet, so today's counts are taken as they are). */
export const rewrite = (old: Baseline | undefined, counts: Baseline): Rewrite => {
  const next: Record<string, Record<string, number>> = {};
  const refused: string[] = [];
  const lowered: string[] = [];
  for (const [file, rule, now] of pairs(counts).sort()) {
    const allowed = old === undefined ? now : (old[file]?.[rule] ?? 0);
    const state = standing(now, allowed);
    if (state === 'higher') refused.push(`${file} (${rule})`);
    else if (state === 'lower') lowered.push(`${file} (${rule})`);
    if (now > 0) (next[file] ??= {})[rule] = now;
  }
  for (const [file, rule] of pairs(old)) {
    if (counts[file]?.[rule] === undefined) lowered.push(`${file} (${rule})`);
  }
  return { next, refused, lowered };
};
