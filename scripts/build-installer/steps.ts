/**
 * The disk half of the installer build script: lists folders (read only), writes the
 * app stub and the electron-builder config, runs the two builds and checks the result. The
 * decisions (what is written, what is refused) are in `plan.ts`.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { PRODUCT_NAME } from '../../packages/contracts/src/product.ts';
import { UPDATE_HASH_SUFFIX } from '../../packages/contracts/src/update.ts';
import { sha256OfFile } from '../../packages/infra/src/files/sha256-of-file.ts';
import { OUT_FOLDERS } from '../build-app/plan.ts';

import {
  MIN_INSTALLER_BYTES,
  hashFileContent,
  STAGE_MAIN,
  builderArgs,
  builderEnv,
  configContent,
  diffListings,
  includeContent,
  installerOutProblem,
  pinnedHashesContent,
  UNINSTALL_RESOURCES,
  UNINSTALL_SCRIPTS,
  isUnchanged,
  stagePackageJson,
  CONFIG_FILE,
  bundleMarker,
  catalogVersion,
  envProblem,
  installerPlan,
  isEarlierConfig,
  pnpmExe,
  pnpmVersion,
} from './plan.ts';
import { unlistedEntries } from './guards.ts';

import type { InstallerPlan, WatchedDir } from './plan.ts';

/**
 * The pinned pnpm's exe (`packageManager` of `repoDir`'s package.json) under `corepackHome`: a Node
 * script starts it directly, not through a shell shim. Throws when it is not pinned or not there.
 */
export const pinnedPnpm = (repoDir: string, corepackHome: string): string => {
  const manifest = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8')) as {
    packageManager?: unknown;
  };
  const version = pnpmVersion(manifest.packageManager);
  if (version === undefined) throw new Error('package.json has no packageManager pnpm@<version>');
  const exe = pnpmExe(corepackHome, version);
  if (!existsSync(exe))
    throw new Error(`${exe} is missing: run pnpm --version once so corepack fetches it`);
  return exe;
};

/**
 * Lists every file under `dir` (and, with `folders`, every folder) as `<prefix>/<relative path>`
 * with its size; a folder is `-1`. A missing `dir` lists as empty. Read only: nothing is opened,
 * and a link is listed, never followed.
 */
export const listTree = (dir: string, prefix: string, folders: boolean): Map<string, number> => {
  const listing = new Map<string, number>();
  if (!existsSync(dir)) return listing;
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      const key = `${prefix}/${relative(dir, path).replaceAll('\\', '/')}`;
      if (entry.isDirectory()) {
        if (folders) listing.set(key, -1);
        walk(path);
      } else {
        listing.set(key, lstatSync(path).size);
      }
    }
  };
  walk(dir);
  return listing;
};

/** The listing of the watched folders on C:, every folder and file of them (read only). */
export const snapshotWatched = (dirs: readonly WatchedDir[]): Map<string, number> => {
  const all = new Map<string, number>();
  for (const { label, dir } of dirs) {
    all.set(label, existsSync(dir) ? -1 : -2); // -2: the folder itself is absent
    for (const [path, size] of listTree(dir, label, true)) all.set(path, size);
  }
  return all;
};

/** True when `file` is an `electron-builder.json` this script wrote (its `appId` is the product's). */
const isOurConfig = (file: string): boolean => {
  try {
    return isEarlierConfig(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return false;
  }
};

/**
 * Checks the output folder against the guards and empties what a previous run left in it: only
 * `stage/` and `dist/`, never the folder itself. Writes nothing else.
 */
export const prepareOutDir = (plan: InstallerPlan): void => {
  const exists = existsSync(plan.outDir);
  const problem = installerOutProblem(plan.outDir, plan.repoDir, {
    exists,
    empty: exists && readdirSync(plan.outDir).length === 0,
    ours: isOurConfig(plan.configFile),
  });
  if (problem !== undefined) throw new Error(problem);
  mkdirSync(plan.outDir, { recursive: true });
  rmSync(plan.stageDir, { recursive: true, force: true });
  rmSync(plan.distDir, { recursive: true, force: true });
};

/** Writes the app stub (`package.json`, `main.mjs`), the config file, and creates both cache folders. */
export const writeStage = (plan: InstallerPlan): void => {
  mkdirSync(plan.stageDir, { recursive: true });
  writeFileSync(join(plan.stageDir, 'package.json'), stagePackageJson(plan.version));
  writeFileSync(join(plan.stageDir, 'main.mjs'), STAGE_MAIN);
  writeFileSync(plan.configFile, configContent(plan));
  writeFileSync(plan.includeFile, includeContent());
  mkdirSync(dirname(plan.pinnedFile), { recursive: true });
  writeFileSync(plan.pinnedFile, pinnedHashesContent(readFileSync(plan.catalogFile, 'utf8')));
  mkdirSync(plan.builderCache, { recursive: true });
  mkdirSync(plan.electronCache, { recursive: true });
};

/** Runs the bundle script on this Node, its output on ours. Throws when it fails. */
const runBundle = (plan: InstallerPlan, bundleDir: string): void => {
  const result = spawnSync(
    process.execPath,
    [join(plan.repoDir, 'scripts', 'build-app.ts'), '--out', bundleDir],
    { cwd: plan.repoDir, stdio: 'inherit' },
  );
  if (result.status !== 0)
    throw new Error(`build-app failed (${String(result.status ?? result.error)})`);
};

/**
 * Runs the pinned electron-builder through `pnpm dlx` from the repo root, so pnpm reads
 * the workspace's settings and its dlx cache stays in `.cache`. Throws when it fails.
 */
export const runBuilder = (
  plan: InstallerPlan,
  pnpm: string,
  base: Readonly<Record<string, string | undefined>>,
): void => {
  const result = spawnSync(pnpm, builderArgs(plan), {
    cwd: plan.repoDir,
    env: builderEnv(plan, base),
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`electron-builder failed (${String(result.status ?? result.error)})`);
  }
};

/**
 * Checks the finished build: the installer exists and is big enough, and `win-unpacked/resources`
 * holds every file of the bundle's folders (`OUT_FOLDERS`) at its size (electron-builder's copy filters
 * could drop a `node_modules` or a `.node` file silently). Returns the installer's path and size.
 */
export const verifyInstaller = (plan: InstallerPlan): { file: string; bytes: number } => {
  const file = join(plan.distDir, plan.installerName);
  if (!existsSync(file)) throw new Error(`the installer was not written: ${file}`);
  const bytes = statSync(file).size;
  if (bytes < MIN_INSTALLER_BYTES) throw new Error(`${file} is only ${String(bytes)} bytes`);
  for (const folder of OUT_FOLDERS) {
    const expected = listTree(join(plan.bundleDir, folder), folder, false);
    const actual = listTree(join(plan.unpackedResources, folder), folder, false);
    const diff = diffListings(expected, actual);
    const missing = [...diff.removed, ...diff.changed];
    if (!isUnchanged({ ...diff, added: [] })) {
      throw new Error(
        `win-unpacked/resources/${folder} differs from the bundle (${String(missing.length)} files), e.g. ${missing.slice(0, 3).join(', ')}`,
      );
    }
  }
  for (const name of [...readdirSync(UNINSTALL_SCRIPTS), 'pinned-sha256.json']) {
    if (!existsSync(join(plan.unpackedResources, UNINSTALL_RESOURCES, name))) {
      throw new Error(
        `win-unpacked/resources/${UNINSTALL_RESOURCES}/${name} is missing: the uninstall wizard needs it`,
      );
    }
  }
  const unlisted = unlistedEntries(readdirSync(plan.unpackedDir), PRODUCT_NAME);
  if (unlisted.length > 0) {
    throw new Error(
      `win-unpacked holds ${unlisted.join(', ')}, which guards.nsh does not remove on uninstall: add the names to guards.ts and guards.nsh`,
    );
  }
  if (!existsSync(join(plan.outDir, CONFIG_FILE))) throw new Error('the config file is gone');
  return { file, bytes };
};

/**
 * Writes `<installer>.sha256` beside the installer (`hashFileContent`): the file a release carries so the studio can check the
 * installer it downloads. Returns the file's path and the digest.
 */
export const writeInstallerHash = async (
  plan: InstallerPlan,
): Promise<{ file: string; sha256: string }> => {
  const installer = join(plan.distDir, plan.installerName);
  const sha256 = await sha256OfFile(installer);
  const file = `${installer}${UPDATE_HASH_SUFFIX}`;
  writeFileSync(file, hashFileContent(sha256, plan.installerName));
  return { file, sha256 };
};

/**
 * Reads what the plan needs from the repo and checks the environment: the studio version, the
 * Electron of the catalog, the pinned pnpm executable and TEMP/TMP off C:. Throws a plain error
 * naming what is wrong. `folders` are the `--out` and `--bundle` paths (defaults under `.cache`).
 */
export const loadSetup = (
  repoDir: string,
  env: Readonly<Record<string, string | undefined>>,
  folders: { readonly out?: string | undefined; readonly bundle?: string | undefined },
): { plan: InstallerPlan; pnpm: string } => {
  const problem = envProblem(env);
  if (problem !== undefined) throw new Error(problem);
  const read = (...path: string[]): string => readFileSync(join(repoDir, ...path), 'utf8');
  const server = JSON.parse(read('apps', 'server', 'package.json')) as { version: string };
  const electronVersion = catalogVersion(read('pnpm-workspace.yaml'), 'electron');
  if (electronVersion === undefined) throw new Error('pnpm-workspace.yaml pins no electron');
  const pnpm = pinnedPnpm(repoDir, env.COREPACK_HOME ?? join(repoDir, '.cache', 'corepack'));
  const plan = installerPlan(repoDir, {
    outDir: resolve(folders.out ?? join(repoDir, '.cache', 'installer')),
    bundleDir: resolve(folders.bundle ?? join(repoDir, '.cache', 'app')),
    version: server.version,
    electronVersion,
    cacheDir: env.ONART_CACHE === '' ? undefined : env.ONART_CACHE,
  });
  return { plan, pnpm };
};

/** Throws unless the bundle folder holds an earlier run of `scripts/build-app.ts` (its marker). */
const requireBundle = (plan: InstallerPlan): void => {
  const marker = bundleMarker(plan.bundleDir);
  if (!existsSync(marker)) throw new Error(`${plan.bundleDir} holds no bundle (no ${marker})`);
};

/** Makes the bundle ready: reuses the earlier one (`reuse`, checked) or runs the bundle script. */
export const prepareBundle = (plan: InstallerPlan, reuse: boolean): void => {
  if (reuse) requireBundle(plan);
  else runBundle(plan, plan.bundleDir);
};
