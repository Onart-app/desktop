/**
 * The NSIS installer of the release, on the repo's
 * Node 26:

 *   node scripts/build-installer.ts [--out <dir>] [--bundle <dir>] [--skip-bundle]

 * Runs `scripts/build-app.ts` into `--bundle` (default `<repo>\.cache\app`), then the pinned
 * electron-builder 26.17.0 through `pnpm dlx` on it, unsigned, per-user NSIS, x64. The output is
 * `--out` (default `<repo>\.cache\installer`, gitignored, on E:): `dist/Onart-Setup-<version>.exe`, its
 * `.sha256` beside it (the file a release carries for the updater) and `dist/win-unpacked/`, with the app stub in `stage/` and the generated `electron-builder.json`.
 * The server, migrations, web/dist, sharp, node.exe, the engine files and uv go in `resources/` as
 * plain files (a Node 26 child cannot read `app.asar`); the shell sits beside them.

 * `ELECTRON_BUILDER_CACHE` and `electronDownload.cache` of the config (electron-builder 26 ignores
 * the `electron_config_cache` variable, which is set only as a safeguard) point into `<repo>\.cache`. Before and after
 * the build the script lists `%LOCALAPPDATA%\electron-builder`, `\electron\Cache`, `\npm-cache` and
 * `\pnpm-cache` (read only) and fails if anything there changed. `--skip-bundle` reuses an earlier
 * bundle. It never runs the installer (only with the user's consent).
 * Exit codes: 0 done, 1 refused or failed (the message says why), 10 not Node 26.
 */
import './node-guard.ts';

import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

import {
  changedOnCMessage,
  diffListings,
  isUnchanged,
  watchedDirs,
} from './build-installer/plan.ts';
import {
  engineHeavyLongest,
  loadSetup,
  prepareOutDir,
  prepareBundle,
  runBuilder,
  snapshotWatched,
  verifyInstaller,
  writeInstallerHash,
  writeSidebar,
  writeStage,
} from './build-installer/steps.ts';

const REPO = resolve(import.meta.dirname, '..');
const USAGE = 'node scripts/build-installer.ts [--out <dir>] [--bundle <dir>] [--skip-bundle]';

const run = async (): Promise<void> => {
  const { values } = parseArgs({
    options: {
      out: { type: 'string' },
      bundle: { type: 'string' },
      'skip-bundle': { type: 'boolean' },
    },
    strict: true,
  });
  const { plan, pnpm } = loadSetup(REPO, process.env, values);
  prepareOutDir(plan);
  const watched = watchedDirs(process.env);
  console.log(
    `Onart installer ${plan.version} (electron ${plan.electronVersion}) -> ${plan.outDir}`,
  );
  const started = Date.now();
  const before = snapshotWatched(watched);
  console.log(
    `- C: listing before: ${String(before.size)} entries in ${watched.map((w) => w.label).join(', ')}`,
  );
  console.log(`- bundle: ${plan.bundleDir}`);
  prepareBundle(plan, values['skip-bundle'] === true);
  writeStage(plan, await engineHeavyLongest(plan));
  await writeSidebar(plan);
  console.log('- electron-builder (pnpm dlx), NSIS per-user, unsigned');
  runBuilder(plan, pnpm, process.env);
  const { file, bytes } = verifyInstaller(plan);
  console.log(
    `- installer: ${file} (${(bytes / 1024 / 1024).toFixed(1)} MB), resources match the bundle`,
  );
  const hashed = await writeInstallerHash(plan);
  console.log(`- sha256: ${hashed.file} (${hashed.sha256})`);
  const diff = diffListings(before, snapshotWatched(watched));
  if (!isUnchanged(diff)) throw new Error(changedOnCMessage(diff));
  console.log(`- C: listing after: unchanged (${String(before.size)} entries)`);
  console.log(`done in ${String(Math.round((Date.now() - started) / 1000))} s`);
};

try {
  await run();
} catch (error) {
  console.error(
    `build-installer: ${error instanceof Error ? error.message : String(error)}\nusage: ${USAGE}`,
  );
  process.exitCode = 1;
}
