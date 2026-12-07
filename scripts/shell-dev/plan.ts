/**
 * The pure half of the dev shell script: which Electron, which folders, the
 * dev marker, the hash of the sources and the command the shell is started with. Nothing here
 * touches the disk or starts a process, so `plan.test.ts` pins all of it; `steps.ts` does the work.
 */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { checkDataDir } from '../../apps/shell/src/args.ts';
import { configuredPort } from '../../apps/shell/src/configured-port.ts';
import { studioOrigin } from '../../apps/shell/src/guards.ts';
import { TOKEN_ENV } from '../../apps/shell/src/agent/secrets.ts';
import { DEV_BUILD, DEV_BUNDLES_DIR, DEV_LAYOUT_FILE } from '../../apps/shell/src/resources.ts';

/** The agent API ports of slot 0..9 (`agent API 9260 + n`); the user's own window is slot 0. */
export const AGENT_PORT_MIN = 9260;
/** The last agent API port. */
export const AGENT_PORT_MAX = 9269;

/** The platform part of Electron's release file names. */
const ELECTRON_PLATFORM = 'win32-x64';

/** What the script is started with. */
export interface ShellDevArgs {
  /** Absolute data dir, never on C:. */
  readonly dataDir: string;
  /** The agent API's port; absent: the shell is started without the API. */
  readonly agentPort: number | undefined;
  /** `--hmr`: also start the Vite dev server of apps/web (unless it answers) and make the shell load it. */
  readonly hmr: boolean;
}

/** The arguments, or why they are refused. */
export type ShellDevArgsResult = ShellDevArgs | { readonly error: string };

/** The agent port in `raw` (absent: undefined), or why it is refused. */
const readAgentPort = (
  raw: string | boolean | undefined,
): number | undefined | { readonly error: string } => {
  if (raw === undefined) return undefined;
  const port = typeof raw === 'string' && /^\d{1,5}$/.test(raw) ? Number(raw) : 0;
  return port >= AGENT_PORT_MIN && port <= AGENT_PORT_MAX
    ? port
    : {
        error: `--agent-port must be a whole number from ${String(AGENT_PORT_MIN)} to ${String(AGENT_PORT_MAX)}, got ${String(raw)}`,
      };
};

/** Reads `argv` (the arguments after the script): `--data-dir <abs>` is required, `--agent-port <n>` and `--hmr` optional. */
export const parseShellDevArgs = (argv: readonly string[]): ShellDevArgsResult => {
  let values: {
    'data-dir'?: string | boolean;
    'agent-port'?: string | boolean;
    hmr?: boolean;
  };
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        'data-dir': { type: 'string' },
        'agent-port': { type: 'string' },
        hmr: { type: 'boolean' },
      },
      strict: true,
    }));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  const dataDir = checkDataDir(values['data-dir']);
  if (typeof dataDir === 'object') return dataDir;
  const agentPort = readAgentPort(values['agent-port']);
  return typeof agentPort === 'object'
    ? agentPort
    : { dataDir, agentPort, hmr: values.hmr === true };
};

/**
 * Whether `argv` asks only to prepare: `--prepare` alone unpacks Electron and builds the bundle, prints
 * where they are and starts nothing. The agent instances start their own shells from them.
 */
export const isPrepareOnly = (argv: readonly string[]): boolean =>
  argv.length === 1 && argv[0] === '--prepare';

/** The Electron version the catalog of `pnpm-workspace.yaml` pins, or why it cannot be read. */
export const electronVersion = (
  workspaceYaml: string,
): { readonly version: string } | { readonly error: string } => {
  const catalog = /^catalog:\s*\r?\n((?:[ \t]+.*\r?\n?|\s*\r?\n)*)/m.exec(workspaceYaml)?.[1] ?? '';
  const found = /^[ \t]+electron:\s*['"]?(\d+\.\d+\.\d+)['"]?[ \t]*(?:#.*)?\r?$/m.exec(catalog);
  return found?.[1] === undefined
    ? { error: 'pnpm-workspace.yaml has no pinned `electron` in its catalog' }
    : { version: found[1] };
};

/** The file name of Electron's release zip, as its cache folder and `checksums.json` name it. */
export const electronZipName = (version: string): string =>
  `electron-v${version}-${ELECTRON_PLATFORM}.zip`;

/** The sha256 `checksums.json` of the `electron` package lists for `zipName`, or why there is none. */
export const expectedZipSha = (
  checksums: unknown,
  zipName: string,
): { readonly sha256: string } | { readonly error: string } => {
  const sha =
    typeof checksums === 'object' && checksums !== null && zipName in checksums
      ? (checksums as Record<string, unknown>)[zipName]
      : undefined;
  return typeof sha === 'string' && /^[0-9a-f]{64}$/.test(sha)
    ? { sha256: sha }
    : { error: `the electron package's checksums.json has no sha256 for ${zipName}` };
};

/** The zip in the first folder of `listing` (a folder path and the file names in it) that holds `zipName`. */
export const pickZip = (
  listing: readonly { readonly folder: string; readonly files: readonly string[] }[],
  zipName: string,
): string | undefined => {
  const hit = listing.find((entry) => entry.files.includes(zipName));
  return hit === undefined ? undefined : join(hit.folder, zipName);
};

/** The marker's text: `readBuildId` and `shellResources` read it (`apps/shell/src/resources.ts`). */
export const devMarkerContent = (repoDir: string): string =>
  `${JSON.stringify({ layout: 'dev', repo: repoDir, build: DEV_BUILD }, null, 2)}\n`;

/**
 * The hash of a set of files: sha256 over their sorted `<relative path>\0<content sha256>` lines,
 * the first 12 hex digits. The same sources always give the same folder name.
 */
export const combineHash = (
  files: readonly { readonly path: string; readonly sha256: string }[],
  extra: readonly string[] = [],
): string => {
  const hash = createHash('sha256');
  for (const line of [...extra].sort()) hash.update(`extra\0${line}\n`);
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const file of sorted) hash.update(`${file.path.replaceAll('\\', '/')}\0${file.sha256}\n`);
  return hash.digest('hex').slice(0, 12);
};

/**
 * What goes into the bundle's hash: the shell's sources and the workspace code it bundles
 * (contracts), the lockfile, the bundler's own options. Tests and fakes are left out: they are
 * not in the bundle.
 */
export const HASH_SOURCES = [
  'apps/shell/src',
  'packages/contracts/src',
  'apps/web/src/app/styles/fonts',
  'scripts/build-app/plan.ts',
  'scripts/build-app/bundle.ts',
  'pnpm-lock.yaml',
] as const;

/** Whether a source file (relative to the repo, `/` separated) goes into the hash. */
export const isHashed = (path: string): boolean =>
  !path.endsWith('.test.ts') && !/(^|\/)testing\//.test(path) && !path.endsWith('.d.ts');

/** The folders and files one run of the script works with. */
export interface ShellDevPlan {
  readonly repoDir: string;
  readonly version: string;
  /** The hash of the sources: names the bundle folder. */
  readonly hash: string;
  /** `<shared cache>/electron`: Electron's download cache (`<url hash>/<zip>`), the main tree's in a worktree. */
  readonly electronCache: string;
  /** `<repo>/.cache/electron-dist/<version>`: the unpacked Electron. */
  readonly electronDist: string;
  /** Where the unpack happens before the rename into {@link electronDist}. */
  readonly electronUnpack: string;
  /** `electron.exe` in {@link electronDist}. */
  readonly electronExe: string;
  /** `<repo>/.cache/shell-dev/<hash>`: a finished bundle, renamed into place whole. */
  readonly bundleDir: string;
  /** Where the bundle is built before the rename into {@link bundleDir}. */
  readonly bundleBuild: string;
  /** The bundle's files by name, relative to a bundle folder. */
  readonly bundleFiles: {
    readonly main: string;
    readonly preload: string;
    readonly marker: string;
  };
  /** `<repo>/.cache/tmp`: the shell's `TEMP` and `TMP` (nothing of ours goes to C:). */
  readonly tmpDir: string;
  /** `<repo>/apps/web`: where Vite runs (it reads `vite.config.ts` from here). */
  readonly webDir: string;
  /** Vite's CLI script in the web app's own `node_modules`. */
  readonly viteJs: string;
  /** `<repo>/.cache/vite-dev.log`: what the dev server prints (stdout and stderr, appended). */
  readonly viteLog: string;
  /** `<repo>/.cache/vite-dev.pid`: the PID of the dev server this script started, so it can be ended by that PID. */
  readonly vitePidFile: string;
}

/**
 * Lays out one run; `run.pid` makes the build and unpack folders private to this process. `run.sharedCache` holds the Electron
 * zip and its unpacked versions: the main tree's `.cache` (`ONART_CACHE` names it), so a worktree reuses
 * them; the rest stays in this tree's `.cache`.
 */
export const shellDevPlan = (
  repoDir: string,
  version: string,
  hash: string,
  run: { readonly pid: number; readonly sharedCache?: string | undefined },
): ShellDevPlan => {
  const { pid } = run;
  const cache = join(repoDir, '.cache');
  const sharedCache = run.sharedCache ?? cache;
  const bundles = join(repoDir, ...DEV_BUNDLES_DIR);
  const distRoot = join(sharedCache, 'electron-dist');
  return {
    repoDir,
    version,
    hash,
    electronCache: join(sharedCache, 'electron'),
    electronDist: join(distRoot, version),
    electronUnpack: join(distRoot, `.unpack-${version}-${String(pid)}`),
    electronExe: join(distRoot, version, 'electron.exe'),
    bundleDir: join(bundles, hash),
    bundleBuild: join(bundles, `.build-${hash}-${String(pid)}`),
    bundleFiles: {
      main: join('shell', 'main.mjs'),
      preload: join('shell', 'preload.cjs'),
      marker: DEV_LAYOUT_FILE,
    },
    tmpDir: join(cache, 'tmp'),
    webDir: join(repoDir, 'apps', 'web'),
    viteJs: join(repoDir, 'apps', 'web', 'node_modules', 'vite', 'bin', 'vite.js'),
    viteLog: join(cache, 'vite-dev.log'),
    vitePidFile: join(cache, 'vite-dev.pid'),
  };
};

/** Why `plan`'s folders may not be used (a repo on C:), or undefined. */
export const planProblem = (plan: ShellDevPlan): string | undefined =>
  /^c:/i.test(plan.repoDir) ? `${plan.repoDir} is on C:: nothing of ours goes there` : undefined;

/** How the shell is started: the Electron exe, its arguments and the environment. */
export interface ShellLaunch {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly cwd: string;
}

/**
 * The command that starts the dev shell: `electron.exe <bundle>/shell/main.mjs --data-dir <d>
 * [--agent-port <n>] [--hmr]`. `TEMP` and `TMP` point inside the repo (E:); `ELECTRON_RUN_AS_NODE` is
 * dropped, or Electron would run as plain Node and never open a window. The broker's token variable is
 * dropped too: this is the user's window, which makes its own token, and a stale instance token left in
 * the starting shell's environment must not reach it. The user's window makes its owner token itself
 * (`<data>/shell/agent/owner-token`, read by `rig --owner`).
 */
export const shellLaunch = (
  plan: ShellDevPlan,
  args: ShellDevArgs,
  baseEnv: Readonly<Record<string, string | undefined>>,
): ShellLaunch => {
  const env: Record<string, string | undefined> = {
    ...baseEnv,
    TEMP: plan.tmpDir,
    TMP: plan.tmpDir,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- the name is the shared constant, deleting is the point
  delete env[TOKEN_ENV];
  return {
    command: plan.electronExe,
    args: [
      join(plan.bundleDir, plan.bundleFiles.main),
      '--data-dir',
      args.dataDir,
      ...(args.agentPort === undefined ? [] : ['--agent-port', String(args.agentPort)]),
      ...(args.hmr ? ['--hmr'] : []),
    ],
    env,
    cwd: plan.repoDir,
  };
};

/**
 * The studio's origin the Vite dev server proxies `/rpc`, `/files` and `/hub` to: the `ports.server` of the data
 * folder's `config.json` (`configuredPort`, the way the shell and the studio read it), else the default port.
 */
export const studioOriginFor = (configText: string | undefined): string =>
  studioOrigin(configuredPort(configText));

/**
 * How the SPA's Vite dev server is started: the pinned Node on Vite's own CLI, in `apps/web` (its
 * `vite.config.ts` binds 127.0.0.1:9242 strictly and proxies to `ONART_URL`). `TEMP` and `TMP` stay inside the
 * repo (E:); `ONART_AGENT_SPA` is dropped, so the page is the user's SPA and not an agent instance's.
 */
export const viteLaunch = (
  plan: ShellDevPlan,
  nodeExe: string,
  studio: string,
  baseEnv: Readonly<Record<string, string | undefined>>,
): ShellLaunch => {
  const env: Record<string, string | undefined> = {
    ...baseEnv,
    TEMP: plan.tmpDir,
    TMP: plan.tmpDir,
    ONART_URL: studio,
  };
  delete env.ONART_AGENT_SPA;
  return { command: nodeExe, args: [plan.viteJs], env, cwd: plan.webDir };
};
