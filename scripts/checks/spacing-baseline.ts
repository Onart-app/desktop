import '../node-guard.ts';

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { BASELINE_PATH, countSpacing, inScope, REPO_ROOT, standing } from './spacing-ratchet.ts';

import type { Baseline } from './spacing-ratchet.ts';

/*
 * `node scripts/checks/spacing-baseline.ts [--write]`: counts the places a widget's or feature's style sets padding, margin or
 * inset (the style ratchet, `spacing-ratchet.ts`) and compares them with `spacing-baseline.json`. Without `--write` it only says what
 * would change. With `--write` it rewrites the baseline downwards: lower counts are recorded and files that fell to zero leave the
 * list; a file that is new or higher is refused (exit 1) and nothing is written. A missing baseline file is made from today's counts.
 * Exit codes: 0 nothing refused, 1 a file above its baseline.
 */

/** What a rewrite makes of the old baseline and today's counts. */
export interface Rewrite {
  /** The baseline to write: today's counts, no zeros. */
  readonly next: Baseline;
  /** Files that are new or above their old count. */
  readonly refused: readonly string[];
  /** Files whose count fell (or went away). */
  readonly lowered: readonly string[];
}

/** Today's `counts` against the `old` baseline (`undefined`: none yet, so today's counts are taken as they are). */
export const rewrite = (
  old: Baseline | undefined,
  counts: Readonly<Record<string, number>>,
): Rewrite => {
  const next: Record<string, number> = {};
  const refused: string[] = [];
  const lowered: string[] = [];
  for (const file of Object.keys(counts).sort()) {
    const now = counts[file] ?? 0;
    const state = standing(now, old ?? counts, file);
    if (state === 'new' || state === 'higher') refused.push(file);
    else if (state === 'lower') lowered.push(file);
    if (now > 0) next[file] = now;
  }
  for (const file of Object.keys(old ?? {})) {
    if (counts[file] === undefined) lowered.push(file);
  }
  return { next, refused, lowered };
};

/** The files in the ratchet's scope under `dir` (from the repo root, `/`-separated). */
const scopeFiles = (dir: string): string[] =>
  readdirSync(join(REPO_ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return scopeFiles(path);
    return inScope(path) ? [path] : [];
  });

/** The count of every file in scope. */
const countAll = (): Record<string, number> =>
  Object.fromEntries(
    ['widgets', 'features'].flatMap((layer) =>
      scopeFiles(`apps/web/src/${layer}`).map(
        (file) => [file, countSpacing(file, readFileSync(join(REPO_ROOT, file), 'utf8'))] as const,
      ),
    ),
  );

const main = (write: boolean): number => {
  const file = join(REPO_ROOT, BASELINE_PATH);
  const old = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Baseline) : undefined;
  const { next, refused, lowered } = rewrite(old, countAll());
  for (const path of refused) process.stderr.write(`above the baseline: ${path}\n`);
  if (refused.length > 0) return 1;
  const total = Object.values(next).reduce((sum, count) => sum + count, 0);
  process.stdout.write(
    `${String(Object.keys(next).length)} files, ${String(total)} declarations; ${String(lowered.length)} lower than the baseline\n`,
  );
  if (write) writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  return 0;
};

if (import.meta.main) process.exitCode = main(process.argv.includes('--write'));
