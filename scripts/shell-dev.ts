import './node-guard.ts';

import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  electronVersion,
  electronZipName,
  expectedZipSha,
  isPrepareOnly,
  parseShellDevArgs,
  planProblem,
  shellDevPlan,
  shellLaunch,
  studioOriginFor,
  viteLaunch,
} from './shell-dev/plan.ts';
import {
  ensureBundle,
  ensureElectron,
  ensureVite,
  launchShell,
  sourceHash,
} from './shell-dev/steps.ts';

import type { ShellDevArgs, ShellDevPlan } from './shell-dev/plan.ts';

/*
 * `node scripts/shell-dev.ts --data-dir <abs> [--agent-port 9260] [--hmr]`: the
 * lead's app on the repo's dev layout. It unpacks the cached Electron zip once (sha256 checked
 * against the `electron` package's checksums.json) into `.cache/electron-dist/<version>/`, bundles
 * the shell with the dev constants into `.cache/shell-dev/<hash>/` (renamed into place whole; rebuilt
 * only when the sources change) with the dev marker `dev-layout.json`, and starts
 * `electron.exe <bundle>/shell/main.mjs` detached with TEMP and TMP inside `.cache/tmp` (E:). The
 * shell finds the studio at `--data-dir` (attach or start it through the repo launcher), exactly as
 * `onart up` would; `scripts/app-launcher/Onart.exe` runs this script for the shortcut. Prints one JSON line. Exit codes: 0 started, 1 failed (the message says
 * why), 2 bad arguments, 10 not Node 26. `--hmr` (never on by default) also makes sure the Vite dev server of
 * `apps/web` answers on 9242 (it proxies `/rpc`, `/files` and `/hub` to the studio of `--data-dir`; started detached unless it
 * already answers, its output in `.cache/vite-dev.log`, its PID and the studio it proxies to in `.cache/vite-dev.pid`, never stopped by this script; a Vite it did not start, or one that proxies to another studio, is refused) and
 * starts the shell with `--hmr`, so it loads that page and an edit shows at once. `--prepare` alone does the first two steps only and prints where
 * Electron and the bundle are (the agent instances start from them).
 */

const REPO = resolve(import.meta.dirname, '..');

/** The pinned Electron version and the sha256 its zip must have (the `electron` package's own list). */
const pinnedElectron = (): { readonly version: string; readonly sha256: string } => {
  const pinned = electronVersion(readFileSync(join(REPO, 'pnpm-workspace.yaml'), 'utf8'));
  if ('error' in pinned) throw new Error(pinned.error);
  const checksums: unknown = JSON.parse(
    readFileSync(join(REPO, 'apps', 'shell', 'node_modules', 'electron', 'checksums.json'), 'utf8'),
  );
  const expected = expectedZipSha(checksums, electronZipName(pinned.version));
  if ('error' in expected) throw new Error(expected.error);
  return { version: pinned.version, sha256: expected.sha256 };
};

/** The plan of this run for the pinned Electron: folders, hash of the sources, no disk work yet. */
const planThisRun = async (): Promise<{
  readonly plan: ShellDevPlan;
  readonly sha256: string;
}> => {
  const electronPin = pinnedElectron();
  const plan = shellDevPlan(
    REPO,
    electronPin.version,
    await sourceHash(REPO, electronPin.version),
    { pid: process.pid, sharedCache: process.env.ONART_CACHE },
  );
  const problem = planProblem(plan);
  if (problem !== undefined) throw new Error(problem);
  mkdirSync(plan.tmpDir, { recursive: true });
  return { plan, sha256: electronPin.sha256 };
};

/** `--prepare`: Electron and the bundle are made, their places printed, nothing starts (the agent broker's `up`). */
const prepare = async (): Promise<void> => {
  const { plan, sha256 } = await planThisRun();
  await ensureElectron(plan, sha256);
  await ensureBundle(plan);
  process.stdout.write(
    `${JSON.stringify({ prepared: true, version: plan.version, electronExe: plan.electronExe, bundleDir: plan.bundleDir, main: join(plan.bundleDir, plan.bundleFiles.main) })}\n`,
  );
};

/** The text of `<dataDir>/config.json`, or undefined when it cannot be read (the default port then). */
const configTextOf = (dataDir: string): string | undefined => {
  try {
    return readFileSync(join(dataDir, 'config.json'), 'utf8');
  } catch {
    return undefined;
  }
};

/** `--hmr`: the Vite dev server answers, proxying to the studio this data folder names; what it came to, for the output line. */
const prepareHmr = async (
  plan: ShellDevPlan,
  args: ShellDevArgs,
): Promise<{ readonly reused: boolean; readonly pid: number | null } | null> => {
  if (!args.hmr) return null;
  const studio = studioOriginFor(configTextOf(args.dataDir));
  const vite = await ensureVite(plan, viteLaunch(plan, process.execPath, studio, process.env));
  return { reused: vite.reused, pid: vite.pid ?? null };
};

const run = async (): Promise<void> => {
  if (isPrepareOnly(process.argv.slice(2))) {
    await prepare();
    return;
  }
  const args = parseShellDevArgs(process.argv.slice(2));
  if ('error' in args) {
    process.stderr.write(
      `shell-dev: ${args.error}\nusage: node scripts/shell-dev.ts --data-dir <abs> [--agent-port 9260] [--hmr]\n`,
    );
    process.exitCode = 2;
    return;
  }
  const { plan, sha256 } = await planThisRun();
  const electron = await ensureElectron(plan, sha256);
  // the shell of the data folder it starts may run an older bundle too: its record keeps that one
  const bundle = await ensureBundle(plan, undefined, {
    dataDirs: [join(plan.repoDir, 'data'), args.dataDir],
  });
  const hmr = await prepareHmr(plan, args);
  const pid = launchShell(shellLaunch(plan, args, process.env));
  process.stdout.write(
    `${JSON.stringify({ started: true, pid, electron: plan.electronExe, electronReused: electron.reused, bundle: plan.bundleDir, bundleReused: bundle.reused, dataDir: args.dataDir, agentPort: args.agentPort ?? null, hmr })}\n`,
  );
};

run().catch((error: unknown) => {
  process.stderr.write(`shell-dev: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
