/**
 * The release bundle, on the repo's Node 26:

 *   node scripts/build-app.ts [--out <dir>] [--skip-web]

 * Writes, under `--out` (default `<repo>\.cache\app`, gitignored, on E:):

 *   server/main.mjs, server/launcher.mjs,
 *   server/cli.mjs                         rolldown bundles (ESM, Node builtins and sharp external); the CLI is
 *                                          `apps/cli/src/main.ts`, with `SKILL.md` and `onart.exe` beside it
 *   server/runtime-layout.json             { layout: "packaged", version, build }: makes the bundle "installed"
 *                                          (`build` = `<version>+<UTC stamp>`: `/health` reports it, the shell compares it)
 *   shell/main.mjs, shell/preload.cjs      the Electron shell: main as ESM, preload as CJS,
 *                                          `electron` external; the Electron binary is not bundled
 *   migrations/                            the SQL migrations
 *   web/dist/                              the SPA, built into place (apps/web/dist is not touched); its
 *                                          `third-party.json` (the licence list) is the committed one, copied from `apps/web/public`
 *   node_modules/                          sharp, its binding and its dependencies, as files
 *   node/node.exe                          Node 26 from the pnpm store, sha256 checked
 *   uv/uv.exe, uv/LICENSE-*                uv, its zip fetched by the sha256 pinned in `build-app/plan.ts` (kept in
 *                                          `<repo>/.cache/downloads`), run once with `--version` before the build ends
 *   vc/msvcp140.dll, vcruntime140.dll,
 *   vc/vcruntime140_1.dll                  the Visual C++ runtime, copied read-only from the build machine's System32; the engine
 *                                          install and the llama.cpp supply copy them beside Python and llama-server where a PC lacks them

 * `--skip-web` leaves `web/dist` out (for the smoke run of the server alone). The output
 * folder must be empty or an earlier bundle of this script, and never on C:. No Electron binary
 * (the installer brings it). A packaged `node/node.exe server/launcher.mjs up --data-dir <d>`
 * starts the studio (`scripts/smoke-app.ts` does it once on a scratch folder).
 * Exit codes: 0 done, 1 refused or failed (the message says why), 10 not Node 26.
 */
import './node-guard.ts';

import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { UV_PIN } from '../packages/infra/src/engine/install/pins.ts';

import { buildWeb, bundleServer, bundleShell } from './build-app/bundle.ts';
import { buildId, buildPlan, pinnedNodeVersion } from './build-app/plan.ts';
import {
  bundleUv,
  bundleVcRuntime,
  copyCliFiles,
  copyEngineFiles,
  copyMigrations,
  copyNode,
  copySharp,
  prepareOutDir,
  verifyOutput,
  writeMarker,
} from './build-app/steps.ts';

const REPO = resolve(import.meta.dirname, '..');
const USAGE = 'node scripts/build-app.ts [--out <dir>] [--skip-web]';

const run = async (): Promise<void> => {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, 'skip-web': { type: 'boolean' } },
    strict: true,
  });
  const withWeb = values['skip-web'] !== true;
  const read = (...path: string[]): string => readFileSync(join(REPO, ...path), 'utf8');
  const server = JSON.parse(read('apps', 'server', 'package.json')) as { version: string };
  const pin = pinnedNodeVersion(JSON.parse(read('package.json')), read('pnpm-lock.yaml'));
  if ('error' in pin) throw new Error(pin.error);
  const build = buildId(server.version, new Date());
  const plan = buildPlan(
    REPO,
    resolve(values.out ?? join(REPO, '.cache', 'app')),
    server.version,
    build,
  );

  console.log(`Onart ${plan.build} -> ${plan.outDir}`);
  prepareOutDir(plan);
  console.log('- server, launcher and CLI (rolldown)');
  const files = await bundleServer(plan);
  console.log(`  ${files.join(', ')}`);
  console.log('- shell main (esm) and preload (cjs)');
  console.log(`  ${(await bundleShell(plan)).join(', ')}`);
  writeMarker(plan);
  console.log('- migrations, engine files, sharp');
  copyMigrations(plan);
  copyEngineFiles(plan);
  copySharp(plan);
  copyCliFiles(plan);
  if (withWeb) {
    console.log('- web/dist (vite)');
    buildWeb(plan);
  }
  console.log(`- node ${pin.version}`);
  await copyNode(plan, pin.version);
  console.log(`- uv ${UV_PIN.version}`);
  await bundleUv(plan);
  console.log('- Visual C++ runtime (from the system folder)');
  bundleVcRuntime(plan);
  verifyOutput(plan, withWeb);
  console.log('done');
};

try {
  await run();
} catch (error) {
  console.error(
    `build-app: ${error instanceof Error ? error.message : String(error)}\nusage: ${USAGE}`,
  );
  process.exitCode = 1;
}
