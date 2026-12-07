/**
 * The template importer, dev-time only. Windows, on the repo's Node 26:

 *   node scripts/import-template.ts capture           the sandbox engine on the CPU -> the object_info fixture, once
 *   node scripts/import-template.ts survey            the research set of 38 text-to-image templates: bound or refused
 *   node scripts/import-template.ts import<id>        entries/<id>/review.json + the template -> entry.json, thumb.json
 *   node scripts/import-template.ts refresh[<id>]     the seed's review facts built again offline from the stored graphs
 *   node scripts/import-template.ts validate<id>     the entry's graphs through the sandbox engine's POST /prompt

 * A thin CLI over `scripts/import-template/`. `--keep-cache` keeps the downloaded wheels in `.cache/tmp/import-template`; without it
 * the folder is removed when the command ends. Exit codes: 0 done, 1 refused or failed (the message says why), 2 usage, 10 not Node 26.
 */
import './node-guard.ts';

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeCommandRunner } from '../packages/infra/src/engine/install/index.ts';
import { makeWindowsProcessInfo } from '../packages/infra/src/engine/windows-processes.ts';
import { runCli } from './import-template/cli.ts';
import { makeFamilySearch } from '../packages/infra/src/template-catalog/family-search.ts';
import { makeRepoLookup } from '../packages/infra/src/template-catalog/repo-lookup.ts';

process.exitCode = await runCli(process.argv.slice(2), {
  repoDir: resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  fetch,
  run: makeCommandRunner(),
  info: makeWindowsProcessInfo(),
  lookup: makeRepoLookup(),
  search: makeFamilySearch(),
  systemRoot: process.env.SystemRoot ?? 'C:\\Windows',
  out: (line) => {
    console.log(line);
  },
  err: (line) => {
    console.error(line);
  },
});
