import '../node-guard.ts';

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { checkAuthors } from './authors.ts';
import {
  countByRule,
  formatHit,
  missingImports,
  parsePublicList,
  readPrivateList,
  scanFiles,
  walkFiles,
} from './scan.ts';
import { ensureTool, GITLEAKS, runGitleaks, runTrufflehog, TRUFFLEHOG } from './tools.ts';

import type { Hit } from './scan.ts';

/**
 * The checks of the public tree, run from a checkout or an export:
 *
 *   node scripts/publish/scan-run.ts [<folder>] [--report] [--secrets <cache>] [--authors]
 *
 * Reads every file of the folder (the tracked files when it is a git checkout, every file otherwise) against the public list and,
 * when `ONART_SCAN_PRIVATE` names a file, the private word list; follows the relative imports; with `--secrets <cache>` runs the
 * pinned gitleaks and trufflehog (fetched into `<cache>`); with `--authors` checks the commit addresses of the checkout. A hit
 * prints its file, line and rule, never the text. Exit codes: 0 clean (or `--report`), 1 hits, 10 not Node 26.
 */
const run = async (): Promise<number> => {
  const { values, positionals } = parseArgs({
    options: {
      report: { type: 'boolean' },
      secrets: { type: 'string' },
      authors: { type: 'boolean' },
    },
    allowPositionals: true,
    strict: true,
  });
  const root = resolve(positionals[0] ?? '.');
  const list = parsePublicList(readFileSync(join(import.meta.dirname, 'scan-public.json'), 'utf8'));
  const tracked = (): string[] =>
    execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 })
      .split('\0')
      .filter((path) => path !== '');
  const files = existsSync(join(root, '.git')) ? tracked() : walkFiles(root);
  const privateEntries = readPrivateList(process.env, (path) => readFileSync(path, 'utf8'));
  const hits: Hit[] = [
    ...scanFiles(root, files, {
      list,
      ...(privateEntries === undefined ? {} : { privateEntries }),
    }),
    ...missingImports(root, files),
  ];
  if (values.secrets !== undefined) {
    const cache = resolve(values.secrets);
    hits.push(
      ...runGitleaks(await ensureTool(GITLEAKS, cache), root, list, join(cache, 'run')),
      ...runTrufflehog(await ensureTool(TRUFFLEHOG, cache), root, list, join(cache, 'run')),
    );
  }
  for (const hit of hits) console.log(formatHit(hit));
  for (const [rule, count] of countByRule(hits)) console.log(`${rule}: ${String(count)}`);
  const problems = values.authors === true ? checkAuthors(root) : [];
  for (const problem of problems) console.log(`commit address: ${problem}`);
  console.log(`${String(files.length)} files, ${String(hits.length + problems.length)} findings`);
  return values.report === true || hits.length + problems.length === 0 ? 0 : 1;
};

try {
  process.exitCode = await run();
} catch (error) {
  console.error(`scan: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
