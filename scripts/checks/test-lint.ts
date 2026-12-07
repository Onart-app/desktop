import '../node-guard.ts';

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import { ESLint } from 'eslint';

import { withoutTypeInformation } from '../../eslint.config.ts';
import { BASELINE_PATH, REPO_ROOT, rewrite } from './test-lint/baseline.ts';
import { testLintConfig } from './test-lint/index.ts';

import type { Baseline } from './test-lint/baseline.ts';

/*
 * `node scripts/checks/test-lint.ts [--write]`: counts, in every test file, the faults of the test-lint rules (the forbidden
 * kinds of test, `scripts/checks/test-lint/`) and compares them with `test-lint-baseline.json`. Without `--write` it only says what
 * would change. With `--write` it rewrites the list downwards: lower counts are recorded and files and rules that fell to zero leave
 * it; a file or rule that is new or above its old count is refused (exit 1) and nothing is written. A missing list is made from
 * today's counts. The rules run inside the gate's eslint steps; this is the only way the list is written.
 * Exit codes: 0 nothing refused, 1 something above the list.
 */

/** The folders no test of ours lives in. */
const SKIPPED = new Set([
  'node_modules',
  '.git',
  '.cache',
  'data',
  'trash',
  'coverage',
  '.vitest',
  'dist',
]);

/** The test files under `dir` (from the repo root, `/`-separated). */
const testFiles = (dir: string): string[] =>
  readdirSync(join(REPO_ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = dir === '' ? entry.name : `${dir}/${entry.name}`;
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : testFiles(path);
    return entry.name.endsWith('.test.ts') ? [path] : [];
  });

/** Every fault of every test file, counted by file and rule with the list set aside. */
const countAll = async (): Promise<Record<string, Record<string, number>>> => {
  // the repo's own configuration with no TypeScript program (the rules read syntax only), then the rules held against an empty
  // list: every fault counts, and a comment hides nothing
  const eslint = new ESLint({
    cwd: REPO_ROOT,
    overrideConfigFile: join(REPO_ROOT, 'eslint.config.ts'),
    overrideConfig: [
      withoutTypeInformation,
      { linterOptions: { noInlineConfig: true } },
      ...testLintConfig({}),
    ],
    flags: ['unstable_native_nodejs_ts_config'],
  });
  const counts: Record<string, Record<string, number>> = {};
  for (const result of await eslint.lintFiles(testFiles(''))) {
    const file = relative(REPO_ROOT, result.filePath).replaceAll('\\', '/');
    for (const { ruleId } of result.messages) {
      if (ruleId?.startsWith('test-lint/') !== true) continue;
      const rules = (counts[file] ??= {});
      const rule = ruleId.slice('test-lint/'.length);
      rules[rule] = (rules[rule] ?? 0) + 1;
    }
  }
  return counts;
};

/** One line a rule: the files it lists and the faults they hold. */
const summary = (list: Baseline): string[] => {
  const byRule = new Map<string, { files: number; faults: number }>();
  for (const rules of Object.values(list)) {
    for (const [rule, count] of Object.entries(rules)) {
      const sum = byRule.get(rule) ?? { files: 0, faults: 0 };
      byRule.set(rule, { files: sum.files + 1, faults: sum.faults + count });
    }
  }
  return [...byRule]
    .sort()
    .map(([rule, { files, faults }]) => `${rule}: ${String(faults)} in ${String(files)} files`);
};

const main = async (write: boolean): Promise<number> => {
  const file = join(REPO_ROOT, BASELINE_PATH);
  const old = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Baseline) : undefined;
  const { next, refused, lowered } = rewrite(old, await countAll());
  for (const entry of refused) process.stderr.write(`above the list: ${entry}\n`);
  if (refused.length > 0) return 1;
  for (const line of summary(next)) process.stdout.write(`${line}\n`);
  process.stdout.write(`${String(lowered.length)} entries lower than the list\n`);
  if (write) writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  return 0;
};

if (import.meta.main) process.exitCode = await main(process.argv.includes('--write'));
