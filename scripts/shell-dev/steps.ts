/**
 * The disk half of the dev shell script: hashes the sources, unpacks the cached
 * Electron zip after a sha256 check, bundles the shell into a per-hash folder renamed into place
 * whole (amendment 5 of the cross-check), and starts the shell. The decisions are in `plan.ts`.
 * What starts a process or unpacks a zip is a parameter, so `steps.test.ts` runs it on fakes.
 */
import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { HMR_PAGE } from '../../apps/shell/src/hmr.ts';
import { DEV_BUILD } from '../../apps/shell/src/resources.ts';
import { liveShellBundle } from '../../apps/shell/src/shell-record.ts';
import { bundleShell } from '../build-app/bundle.ts';
import { SHELL_DEFINES, buildPlan } from '../build-app/plan.ts';
import { sha256Of } from '../build-app/steps.ts';

import {
  HASH_SOURCES,
  combineHash,
  devMarkerContent,
  electronZipName,
  isHashed,
  pickZip,
} from './plan.ts';

import type { ProcessLook } from '../../apps/shell/src/process-look.ts';
import type { BuildPlan } from '../build-app/plan.ts';
import type { ShellDevPlan, ShellLaunch } from './plan.ts';

/** Every file below `dir` (absolute paths); none when `dir` is missing. */
const filesUnder = (dir: string): string[] => {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );
};

/**
 * The hash that names the dev bundle's folder: the shell's sources, the workspace code it bundles,
 * the lockfile and the bundler's options ({@link HASH_SOURCES}), plus the Electron version and the
 * repo folder itself — the bundle's marker names the repo, so a renamed repo (`E:\MyStudio` →
 * `E:\Studio`) must build anew instead of reusing a marker that points elsewhere.
 */
export const sourceHash = async (repoDir: string, electronVersion: string): Promise<string> => {
  const files: { path: string; sha256: string }[] = [];
  for (const source of HASH_SOURCES) {
    const absolute = join(repoDir, ...source.split('/'));
    const found =
      source.endsWith('.ts') || source.endsWith('.yaml') ? [absolute] : filesUnder(absolute);
    for (const file of found) {
      const path = relative(repoDir, file).replaceAll('\\', '/');
      if (existsSync(file) && isHashed(path)) files.push({ path, sha256: await sha256Of(file) });
    }
  }
  return combineHash(files, [
    `electron ${electronVersion}`,
    `repo ${resolve(repoDir).toLowerCase()}`,
  ]);
};

/** Unpacks `zip` into the empty folder `dest`. */
export type Extract = (zip: string, dest: string) => Promise<void>;

/** `tar.exe` of Windows 10+ (bsdtar) reads zip files: no new dependency. */
const tarExtract: Extract = (zip, dest) => {
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const result = spawnSync(tar, ['-xf', zip, '-C', dest], { stdio: 'inherit' });
  return result.status === 0
    ? Promise.resolve()
    : Promise.reject(
        new Error(`tar.exe could not unpack ${zip} (${String(result.status ?? result.error)})`),
      );
};

/** Removes a folder this script made (best effort: a locked file stays for the next run). */
const removeOurs = (dir: string): void => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
};

/** Renames `from` to `to`; a failure is swallowed when `to` exists (another run may have won the race): the caller checks `to`. */
const renameInto = (from: string, to: string): void => {
  try {
    renameSync(from, to);
  } catch (error) {
    if (!existsSync(to)) throw error;
  }
};

/**
 * Makes `<repo>/.cache/electron-dist/<version>/electron.exe`: reuses it when there; else finds
 * the cached zip, refuses it unless its sha256 equals `expectedSha256` (the `electron` package's
 * `checksums.json`), unpacks it into a private folder and renames that into place, so a
 * half-unpacked folder is never taken for a finished one. Returns whether it was reused.
 */
export const ensureElectron = async (
  plan: ShellDevPlan,
  expectedSha256: string,
  extract: Extract = tarExtract,
): Promise<{ readonly reused: boolean }> => {
  if (existsSync(plan.electronExe)) return { reused: true };
  const zipName = electronZipName(plan.version);
  const listing = existsSync(plan.electronCache)
    ? readdirSync(plan.electronCache, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => {
          const folder = join(plan.electronCache, entry.name);
          return { folder, files: readdirSync(folder) };
        })
    : [];
  const zip = pickZip(listing, zipName);
  if (zip === undefined) {
    throw new Error(
      `${zipName} is not in ${plan.electronCache}: build the installer once (scripts/build-installer.ts) to fetch it`,
    );
  }
  const actual = await sha256Of(zip);
  if (actual !== expectedSha256) {
    throw new Error(`${zip} has sha256 ${actual}, the electron package lists ${expectedSha256}`);
  }
  removeOurs(plan.electronUnpack);
  mkdirSync(plan.electronUnpack, { recursive: true });
  try {
    await extract(zip, plan.electronUnpack);
    if (!existsSync(join(plan.electronUnpack, 'electron.exe'))) {
      throw new Error(`${zip} holds no electron.exe at its root`);
    }
    renameInto(plan.electronUnpack, plan.electronDist);
    if (!existsSync(plan.electronExe)) {
      throw new Error(
        `${plan.electronDist} exists but holds no electron.exe: move it away and run again`,
      );
    }
  } finally {
    removeOurs(plan.electronUnpack);
  }
  return { reused: false };
};

/** How many finished bundles stay in `.cache/shell-dev`: the one in use and the two before it (a running shell and an agent's instance may hold an older one). */
const BUNDLES_KEPT = 3;

/** A bundle folder is named by its hash: twelve hex digits (`combineHash`); the boot folder and a private build folder are not. */
const isBundleFolder = (name: string): boolean => /^[0-9a-f]{12}$/.test(name);

/** Which shells' records keep their bundle from pruning: their data folders, and the look that judges whether each still lives. */
export interface BundleKeep {
  readonly dataDirs: readonly string[];
  readonly look?: ProcessLook | undefined;
}

/** The bundle folders the live shells of `keep` run from, as comparable paths. */
const bundlesInUse = async (keep: BundleKeep): Promise<Set<string>> => {
  const found = await Promise.all(keep.dataDirs.map((dir) => liveShellBundle(dir, keep.look)));
  return new Set(
    found
      .filter((dir): dir is string => dir !== undefined)
      .map((dir) => resolve(dir).toLowerCase()),
  );
};

/**
 * Marks the bundle of `plan` as just used and removes the older finished ones beyond {@link BUNDLES_KEPT}, the least recently used
 * first; a bundle a live shell's record names is never removed (best effort: a folder a running shell holds open stays for the
 * next run). Never touches anything that is not a bundle folder.
 */
const keepNewestBundles = async (plan: ShellDevPlan, keep: BundleKeep): Promise<void> => {
  const now = new Date();
  utimesSync(plan.bundleDir, now, now);
  const root = dirname(plan.bundleDir);
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isBundleFolder(entry.name))
    .map((entry) => ({
      path: join(root, entry.name),
      used: statSync(join(root, entry.name)).mtimeMs,
    }))
    .sort((a, b) => b.used - a.used);
  const old = folders.filter((folder) => folder.path !== plan.bundleDir).slice(BUNDLES_KEPT - 1);
  if (old.length === 0) return;
  const inUse = await bundlesInUse(keep);
  for (const folder of old.filter((one) => !inUse.has(resolve(one.path).toLowerCase()))) {
    try {
      removeOurs(folder.path);
    } catch {
      // a file held open (a running shell, a scan) keeps the folder for the next run; the start this prune serves must not fail
    }
  }
};

/** The shell bundler: `bundleShell` from the release script, or a fake. */
export type BundleShell = (
  plan: BuildPlan,
  define: Readonly<Record<string, string>>,
) => Promise<string[]>;

/**
 * Makes `<repo>/.cache/shell-dev/<hash>/{shell/main.mjs, shell/preload.cjs, dev-layout.json}`:
 * reuses it when there; else builds into a private folder next to it (the dev constants on) and
 * renames that into place whole, so a running shell's folder is never rewritten and a reload
 * never reads a new preload beside an old main. Returns whether it was reused.
 */
export const ensureBundle = async (
  plan: ShellDevPlan,
  bundle: BundleShell = bundleShell,
  keep: BundleKeep = { dataDirs: [join(plan.repoDir, 'data')] },
): Promise<{ readonly reused: boolean }> => {
  const files = Object.values(plan.bundleFiles);
  const complete = (dir: string): boolean => files.every((file) => existsSync(join(dir, file)));
  if (existsSync(plan.bundleDir)) {
    if (!complete(plan.bundleDir)) {
      throw new Error(`${plan.bundleDir} is incomplete: move it away and run the script again`);
    }
    await keepNewestBundles(plan, keep);
    return { reused: true };
  }
  removeOurs(plan.bundleBuild);
  mkdirSync(plan.bundleBuild, { recursive: true });
  try {
    await bundle(
      buildPlan(plan.repoDir, plan.bundleBuild, plan.version, DEV_BUILD),
      SHELL_DEFINES.dev,
    );
    writeFileSync(join(plan.bundleBuild, plan.bundleFiles.marker), devMarkerContent(plan.repoDir));
    if (!complete(plan.bundleBuild)) throw new Error('the shell bundle is missing a file');
    renameInto(plan.bundleBuild, plan.bundleDir);
    if (!complete(plan.bundleDir)) {
      throw new Error(`${plan.bundleDir} exists but is incomplete: move it away and run again`);
    }
  } finally {
    removeOurs(plan.bundleBuild);
  }
  await keepNewestBundles(plan, keep);
  return { reused: false };
};

/** The slice of `child_process.spawn` the launch uses. */
export type Spawn = (
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly detached: true;
    /** The dev server's: no console window of its own on Windows (a closed window would kill it). */
    readonly windowsHide?: true;
    /** `'ignore'`, or (the dev server) ignore stdin and send stdout and stderr to the file descriptor. */
    readonly stdio: 'ignore' | readonly ['ignore', number, number];
  },
) => { readonly pid?: number | undefined; unref(): void };

/** `child_process.spawn` as {@link Spawn}. */
const realSpawn: Spawn = (command, args, options) =>
  nodeSpawn(command, [...args], {
    ...options,
    env: { ...options.env },
    stdio: options.stdio === 'ignore' ? 'ignore' : [...options.stdio],
  });

/** Starts the shell detached (it outlives this script and its console) and returns its PID. */
export const launchShell = (launch: ShellLaunch, spawn: Spawn = realSpawn): number => {
  const child = spawn(launch.command, launch.args, {
    cwd: launch.cwd,
    env: launch.env,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  if (child.pid === undefined) throw new Error(`could not start ${launch.command}`);
  return child.pid;
};

/** Whether the Vite dev server answers; tests give a fake. */
export type Probe = () => Promise<boolean>;

/** Asks the dev server for the SPA's page: it answers 200 and the page loads Vite's client (so another program on 9242 does not pass). */
const viteProbe: Probe = async () => {
  try {
    const response = await fetch(HMR_PAGE, { signal: AbortSignal.timeout(1500) });
    return response.ok && (await response.text()).includes('/@vite/client');
  } catch {
    return false;
  }
};

/** What {@link ensureVite} waits with; tests give fakes and short times. */
export interface ViteDeps {
  readonly probe?: Probe;
  readonly spawn?: Spawn;
  readonly sleep?: (ms: number) => Promise<void>;
  /** How long the dev server may take to answer after its start (default 30 s). */
  readonly timeoutMs?: number;
  /** How often it is asked meanwhile (default 250 ms). */
  readonly intervalMs?: number;
  /** Whether a process with this PID exists (default: `process.kill(pid, 0)`). */
  readonly alive?: (pid: number) => boolean;
}

/** What `plan.vitePidFile` holds: the dev server this script started and the studio it proxies to (`ONART_URL`, fixed when it starts). */
interface ViteRecord {
  readonly pid: number;
  readonly target: string;
}

const realAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The record in `plan.vitePidFile`, or undefined when there is none or it is not ours to read. */
const readRecord = (plan: ShellDevPlan): ViteRecord | undefined => {
  try {
    const value: unknown = JSON.parse(readFileSync(plan.vitePidFile, 'utf8'));
    if (typeof value !== 'object' || value === null) return undefined;
    const { pid, target } = value as { pid?: unknown; target?: unknown };
    return typeof pid === 'number' && typeof target === 'string' ? { pid, target } : undefined;
  } catch {
    return undefined;
  }
};

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Starts the dev server detached and hidden, its output appended to `plan.viteLog`, and records its PID and its studio in `plan.vitePidFile`. */
const startVite = (plan: ShellDevPlan, launch: ShellLaunch, spawn: Spawn): number => {
  mkdirSync(dirname(plan.viteLog), { recursive: true });
  const log = openSync(plan.viteLog, 'a');
  try {
    const pid = launchShell(launch, (command, args, options) =>
      spawn(command, args, { ...options, stdio: ['ignore', log, log], windowsHide: true }),
    );
    const record: ViteRecord = { pid, target: launch.env.ONART_URL ?? '' };
    writeFileSync(plan.vitePidFile, `${JSON.stringify(record)}\n`);
    return pid;
  } finally {
    closeSync(log);
  }
};

/** The PID of the running dev server when this script started it for the studio `launch` names; else throws (see {@link ensureVite}). */
const ownedVite = (
  plan: ShellDevPlan,
  launch: ShellLaunch,
  alive: (pid: number) => boolean,
): number => {
  const target = launch.env.ONART_URL ?? '';
  const record = readRecord(plan);
  if (record === undefined || !alive(record.pid)) {
    throw new Error(
      `a Vite dev server this script did not start answers ${HMR_PAGE}, and its studio is unknown (it may be proxying to a test studio): end it, then run --hmr again`,
    );
  }
  if (record.target !== target) {
    throw new Error(
      `the Vite dev server (PID ${String(record.pid)}) proxies to ${record.target}, not to ${target}: end that PID, then run --hmr again`,
    );
  }
  return record.pid;
};

/**
 * Makes sure the SPA's Vite dev server answers on 9242: reuses one that does (its page loads
 * `/@vite/client`) when this script started it and it proxies to the studio `launch` names (`ONART_URL` is fixed when
 * Vite starts, so a studio on another port needs a restart of Vite), else starts `launch` detached and waits until it
 * answers. It never stops a server: one this script started keeps running for the next run, and its PID and studio
 * are in `plan.vitePidFile`. Throws when a Vite answers that this script did not start or that proxies elsewhere
 * (the message says which PID to end), when Vite is not installed, or when it does not answer in time (the message
 * names the log).
 */
export const ensureVite = async (
  plan: ShellDevPlan,
  launch: ShellLaunch,
  deps: ViteDeps = {},
): Promise<{ readonly reused: boolean; readonly pid: number | undefined }> => {
  const { probe = viteProbe, spawn = realSpawn, sleep = realSleep, alive = realAlive } = deps;
  if (await probe()) return { reused: true, pid: ownedVite(plan, launch, alive) };
  if (!existsSync(plan.viteJs)) {
    throw new Error(`${plan.viteJs} is missing: run pnpm install, then --hmr again`);
  }
  const pid = startVite(plan, launch, spawn);
  const { timeoutMs = 30_000, intervalMs = 250 } = deps;
  for (let waited = 0; waited < timeoutMs; waited += intervalMs) {
    await sleep(intervalMs);
    if (await probe()) return { reused: false, pid };
  }
  throw new Error(
    `the Vite dev server (PID ${String(pid)}) did not answer ${HMR_PAGE} within ${String(timeoutMs / 1000)} s; see ${plan.viteLog}`,
  );
};
