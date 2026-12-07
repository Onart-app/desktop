/**
 * The list of third-party packages the settings' «Подяки» shows, generated from the dependency trees:
 *
 *   node scripts/build-licenses.ts [--check]
 *
 * Writes `apps/web/public/third-party.json` from the production trees of the server, the shell and the SPA (`pnpm licenses`),
 * and the engine's lock files (a package's licence from PyPI, asked only for what the file on disk does not hold yet). The committed file is what the build ships: the gate checks it
 * (`third-party-file.test.ts`) and the build never regenerates it, so an offline build works.
 * `--check` reads without the network and writes nothing: exit 1 when the file on disk is not what the trees give.
 * Exit codes: 0 done (or current), 1 stale (with `--check`) or failed (the message says why), 10 not Node 26.
 */
import './node-guard.ts';

import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { generateList, listIsCurrent, writeList } from './build-licenses/steps.ts';

const REPO = resolve(import.meta.dirname, '..');
const USAGE = 'node scripts/build-licenses.ts [--check]';

const run = async (): Promise<void> => {
  const { values } = parseArgs({ options: { check: { type: 'boolean' } }, strict: true });
  const corepackHome = process.env.COREPACK_HOME ?? join(REPO, '.cache', 'corepack');
  if (values.check === true) {
    if (!(await listIsCurrent(REPO, corepackHome))) {
      throw new Error('third-party.json is stale: run build-licenses');
    }
    console.log('third-party.json is current');
    return;
  }
  const list = await generateList(REPO, corepackHome);
  const changed = writeList(REPO, list);
  console.log(
    `third-party.json: ${String(list.packages.length)} packages${changed ? ' (written)' : ' (unchanged)'}`,
  );
};

try {
  await run();
} catch (error) {
  console.error(
    `build-licenses: ${error instanceof Error ? error.message : String(error)}\nusage: ${USAGE}`,
  );
  process.exitCode = 1;
}
