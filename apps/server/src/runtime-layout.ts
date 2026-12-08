import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

import { AppError, PRODUCT_NAME } from '@onart/contracts';
import { devUvExe, STUDIO_MIGRATIONS_DIR } from '@onart/infra';
import { z } from 'zod';

import { mainTreeOf } from './main-tree.ts';

/**
 * The file the build script writes next to the bundle. Its presence says "installed app"; a tree
 * without it is the repo (dev). Decided once, at startup.
 */
export const LAYOUT_MARKER_FILE = 'runtime-layout.json';

/**
 * The marker's content: the layout name, the app version (there is no package.json to read) and
 * the build id the bundle script stamped (`/health` reports it).
 */
const MarkerSchema = z.object({
  layout: z.literal('packaged'),
  version: z.string().min(1),
  build: z.string().min(1),
});

/** The build id of a run from the repo: there is no bundle to stamp one. */
export const DEV_BUILD_ID = 'dev';

/** The studio's entry files inside the bundle folder (`<resources>/server/`). */
export const PACKAGED_SERVER_MAIN = 'main.mjs';
/** The launcher's entry inside the bundle folder. */
export const PACKAGED_LAUNCHER_MAIN = 'launcher.mjs';
/** The CLI's entry inside the bundle folder (`onart mcp --http` and the `onart` command run it). */
export const PACKAGED_CLI_MAIN = 'cli.mjs';
/** The `onart` skill's file inside the bundle folder, beside the CLI. */
export const PACKAGED_SKILL_FILE = 'SKILL.md';
/** The `onart.exe` command launcher inside the bundle folder, the file the studio puts onto the user's PATH. */
export const PACKAGED_LAUNCHER_EXE = 'onart.exe';
/** uv's folder under the resources folder. */
export const PACKAGED_UV_DIR = 'uv';
/** `uv.exe` relative to the resources folder. */
export const PACKAGED_UV_EXE = join(PACKAGED_UV_DIR, 'uv.exe');
/** The Visual C++ runtime's folder under the resources folder: the three DLLs copied beside the engine's Python and llama-server where a PC lacks them. */
export const PACKAGED_VC_DIR = 'vc';

/** Where the server's child process keeps its scratch files (never C:). */
export interface ScratchDirs {
  /** `TEMP` and `TMP` of the server process. */
  readonly tmp: string;
  /** `NODE_COMPILE_CACHE` of the server process. */
  readonly compileCache: string;
}

/**
 * Every path the server and the launcher need, for one of two layouts: `dev` (this repo, run
 * from source) and `packaged` (an installed app: a bundle, the migrations, `web/dist` and a
 * `node.exe` under one resources folder). Nothing else in the server computes a path from
 * `import.meta` or `../..`.
 */
export interface RuntimeLayout {
  readonly mode: 'dev' | 'packaged';
  /** The studio version: `apps/server/package.json` in dev, the marker's `version` when packaged. */
  readonly version: string;
  /** The build id `/health` reports: the marker's `build` when packaged, {@link DEV_BUILD_ID} in dev. */
  readonly build: string;
  /** The repo root in dev, the resources folder when packaged. */
  readonly root: string;
  /** The SQL migrations the database opens with. */
  readonly migrationsDir: string;
  /** The SPA build served under `/app/`. */
  readonly webDist: string;
  /** The studio process's entry file. */
  readonly serverMain: string;
  /** The launcher's entry file. */
  readonly launcherMain: string;
  /** The `node.exe` that runs the server: the pinned Node 26 of the repo, or the bundled one. */
  readonly nodeExe: string;
  /**
   * The CLI's entry (`apps/cli/src/main.ts`) the studio runs as `onart mcp --http`: the repo's in dev, the bundled
   * `cli.mjs` when packaged.
   */
  readonly cliMain?: string | undefined;
  /** The `onart` skill's file (`apps/cli/skill/onart/SKILL.md`) `agent.skill` reads: the repo's in dev, the one beside `cli.mjs` when packaged. */
  readonly skillFile?: string | undefined;
  /**
   * The folder of the `onart` command's launchers, the entry the studio puts on the user's PATH: the repo's
   * `.cache/onart-cmd` in dev, `<resources>/cmd` when packaged, where the uninstall removes it with the rest. Absent in a
   * worktree: a studio started from one registers nothing, or the user's `onart` would run that tree's code and die with it.
   */
  readonly commandDir?: string | undefined;
  /** The built `onart.exe` (apps/cli/launcher): the studio copies it into {@link RuntimeLayout.commandDir}; packaged, the one beside `cli.mjs`. */
  readonly launcherExe?: string | undefined;
  /**
   * The `uv.exe` the engine install runs: `<resources>/uv/uv.exe` when packaged. In dev, the pinned uv the repo's tool fetched
   * (`.cache/tools/uv/<version>/uv.exe`, this tree's or the main tree's) when it is there; absent otherwise, and the uv on PATH
   * is the fallback. Read at each use, so a tool run while the studio is up takes effect at once.
   */
  readonly uvExe?: string | undefined;
  /** The folder of the bundled Visual C++ runtime DLLs: `<resources>/vc` when packaged; absent in dev, which bundles none. */
  readonly vcDir?: string | undefined;
  /**
   * Whether this process may copy the shipped engine files into the engine home before a start: an installed app, and the repo's
   * main tree. A worktree's backend never writes into the main tree's home.
   */
  readonly ownsEngineHome: boolean;
  /**
   * The data dir: `override` (`--data-dir`) resolved to absolute; without one, `<repo>/data` in
   * dev. A packaged build has no default and refuses (`INVALID_INPUT`, a plain message).
   */
  resolveDataDir(override: string | undefined): string;
  /**
   * The folder ComfyUI is installed in (`install.json` is read from it) while `paths.engine` is
   * unset: the repo's `engines/comfy` in dev, `engine` beside the data folder when packaged
   * (in the data folder's parent). Not under the data dir.
   */
  engineHome(dataDir: string): string;
  /**
   * The folder model files live in while `paths.models` is unset: the repo's
   * `models` (gitignored) in dev, `models` beside the data folder when packaged. The studio's first model root.
   */
  modelsHome(dataDir: string): string;
  /**
   * The tracked engine files an install copies into the engine home (`launch.py`, the lock, our
   * nodes, the model-paths template): the repo's `engines/comfy` in dev, which is the home itself,
   * so nothing is copied; `<resources>/engine` when packaged.
   */
  readonly engineResources: string;
  /**
   * The folder that holds the engine home: no project's output root may lie in it (`<repo>/engines` in dev, the home itself
   * when packaged). When `engine` (the config's `paths.engine`) is set it is the parent of that home, the root two copies of
   * Onart share, so llama.cpp's folder and the guards follow the home actually in force.
   */
  enginesDir(dataDir: string, engine?: string): string;
  /** The working directory of the server process. */
  serverCwd(dataDir: string): string;
  /** The server process's TEMP and compile cache: `<repo>/.cache` in dev, under the data dir when packaged. */
  scratch(dataDir: string): ScratchDirs;
}

/** `path` with a trailing separator, as the former `new URL('…/', import.meta.url)` constants had. */
const asFolder = (path: string): string => (path.endsWith(sep) ? path : `${path}${sep}`);

/** The parent of the engine home `engine` names, as a folder; `fallback` while no home is named. */
const parentOfEngine = (engine: string | undefined, fallback: string): string =>
  engine === undefined ? fallback : asFolder(dirname(resolve(engine)));

const VersionSchema = z.object({ version: z.string().min(1) });

/**
 * The layout of the repo. Code, the SPA and the engine's tracked files are this tree's; the data, the models and the installed
 * engine are the main tree's (`mainTreeOf`), the same folders when the repo is no worktree.
 */
const devLayout = (moduleDir: string): RuntimeLayout => {
  const root = resolve(moduleDir, '..', '..', '..');
  const main = mainTreeOf(root);
  const version = VersionSchema.parse(
    JSON.parse(readFileSync(join(moduleDir, '..', 'package.json'), 'utf8')),
  ).version;
  const cache = join(root, '.cache');
  return {
    mode: 'dev',
    get uvExe() {
      return [root, main].map((tree) => devUvExe(tree)).find((file) => existsSync(file));
    },
    version,
    build: DEV_BUILD_ID,
    root,
    migrationsDir: STUDIO_MIGRATIONS_DIR,
    webDist: join(root, 'apps', 'web', 'dist'),
    serverMain: join(moduleDir, 'main.ts'),
    launcherMain: join(moduleDir, 'launcher', 'main.ts'),
    nodeExe: process.execPath,
    cliMain: join(root, 'apps', 'cli', 'src', 'main.ts'),
    skillFile: join(root, 'apps', 'cli', 'skill', 'onart', 'SKILL.md'),
    commandDir: root === main ? join(cache, 'onart-cmd') : undefined,
    ownsEngineHome: root === main,
    launcherExe: join(root, 'apps', 'cli', 'launcher', 'onart.exe'),
    resolveDataDir: (override) => resolve(override ?? join(main, 'data')),
    engineResources: join(root, 'engines', 'comfy'),
    modelsHome: () => join(main, 'models'),
    engineHome: () => asFolder(join(main, 'engines', 'comfy')),
    enginesDir: (_dataDir, engine) => parentOfEngine(engine, asFolder(join(main, 'engines'))),
    serverCwd: () => root,
    scratch: () => ({ tmp: join(cache, 'tmp'), compileCache: join(cache, 'node-compile') }),
  };
};

/**
 * The layout of an installed app: `moduleDir` is the bundle folder (`<resources>/server`), the
 * rest sits beside it. No repo default exists: the data dir is required, and the TEMP and the
 * compile cache live under it. The engine home and the models folder are the app's own
 * `engine` and `models` in the data folder's parent, so they follow the one root the
 * data lives in, and an uninstall or an upgrade that removes only what it installed keeps them.
 */
const packagedLayout = (moduleDir: string, version: string, build: string): RuntimeLayout => {
  const root = resolve(moduleDir, '..');
  const beside = (dataDir: string, name: string): string => join(dirname(resolve(dataDir)), name);
  return {
    mode: 'packaged',
    version,
    build,
    root,
    migrationsDir: join(root, 'migrations'),
    webDist: join(root, 'web', 'dist'),
    serverMain: join(moduleDir, PACKAGED_SERVER_MAIN),
    launcherMain: join(moduleDir, PACKAGED_LAUNCHER_MAIN),
    nodeExe: join(root, 'node', 'node.exe'),
    cliMain: join(moduleDir, PACKAGED_CLI_MAIN),
    skillFile: join(moduleDir, PACKAGED_SKILL_FILE),
    commandDir: join(root, 'cmd'),
    ownsEngineHome: true,
    launcherExe: join(moduleDir, PACKAGED_LAUNCHER_EXE),
    uvExe: join(root, PACKAGED_UV_EXE),
    vcDir: join(root, PACKAGED_VC_DIR),
    resolveDataDir: (override) => {
      if (override === undefined) {
        throw new AppError(
          'INVALID_INPUT',
          `${PRODUCT_NAME} (installed build) keeps no default data folder: start it with --data-dir <folder>`,
        );
      }
      return resolve(override);
    },
    engineResources: join(root, 'engine'),
    modelsHome: (dataDir) => beside(dataDir, 'models'),
    engineHome: (dataDir) => asFolder(beside(dataDir, 'engine')),
    enginesDir: (dataDir, engine) => parentOfEngine(engine, asFolder(beside(dataDir, 'engine'))),
    serverCwd: (dataDir) => dataDir,
    scratch: (dataDir) => ({
      tmp: join(dataDir, 'cache', 'tmp'),
      compileCache: join(dataDir, 'cache', 'node-compile'),
    }),
  };
};

/**
 * Decides the layout from `moduleDir` (the folder of this module: `apps/server/src` in dev, the
 * bundle folder when packaged): a `runtime-layout.json` there means packaged. A marker that is
 * unreadable or wrong is an `INTERNAL` error, never a silent fall back to the repo.
 */
export const detectRuntimeLayout = (moduleDir: string = import.meta.dirname): RuntimeLayout => {
  const file = join(moduleDir, LAYOUT_MARKER_FILE);
  if (!existsSync(file)) {
    return devLayout(moduleDir);
  }
  let marker: z.infer<typeof MarkerSchema>;
  try {
    marker = MarkerSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    throw new AppError(
      'INTERNAL',
      `${file} is not a valid layout marker: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  return packagedLayout(moduleDir, marker.version, marker.build);
};

let current: RuntimeLayout | undefined;

/** The layout of this process, decided on the first call and kept. */
export const runtimeLayout = (): RuntimeLayout => (current ??= detectRuntimeLayout());

/**
 * `layout` with ComfyUI's default home inside the studio's own data folder (`<data>\engines\comfy`, the engines' root beside it)
 * instead of the repo's: the layout a studio gets when nothing hands it the real one (`createApp` with no `layout`; only the
 * user's `main.ts` passes it), so a test's or an agent's studio never takes the main tree's engine, the user's own, as its home.
 */
export const withOwnEngineHome = (layout: RuntimeLayout): RuntimeLayout => ({
  ...layout,
  engineHome: (dataDir) => asFolder(join(dataDir, 'engines', 'comfy')),
  enginesDir: (dataDir, engine) => parentOfEngine(engine, asFolder(join(dataDir, 'engines'))),
});

/** The data folder's name inside a root: `<root>\data`, with `engine`, `models` and `projects` beside it. */
const DATA_FOLDER_NAME = 'data';

/**
 * The root whose data folder `dataDir` is (`<root>\data`); undefined when it is named otherwise or lies on a drive's top
 * (`E:\data`: a whole drive is never a root, so such a folder keeps its gallery inside it): it lies in no root.
 */
export const rootOfDataDir = (dataDir: string): string | undefined => {
  const parent = dirname(dataDir);
  return basename(dataDir).toLowerCase() === DATA_FOLDER_NAME && dirname(parent) !== parent
    ? parent
    : undefined;
};

/** The folder the packaged app is installed in: the parent of its resources folder (`layout.root`). */
export const installFolderOf = (layout: RuntimeLayout): string => dirname(layout.root);
