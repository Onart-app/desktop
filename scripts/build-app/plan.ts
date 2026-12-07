/**
 * The pure half of the release bundle script: what goes where in
 * the output folder, the layout marker, the sharp file list, the guards on the output folder
 * and the pinned `node.exe`. Nothing here touches the disk or starts a process, so a test can
 * pin all of it (`plan.test.ts`); `steps.ts` does the work.
 */
import { join, resolve, sep } from 'node:path';

import { FILE_LISTS_DIR, PINS_FILE } from '../../packages/infra/src/engine/install/engine-pins.ts';
import {
  REQUIRED_RESOURCES,
  RESOURCE_DIR,
  RESOURCE_FILES,
} from '../../packages/infra/src/engine/install/pins.ts';
import {
  LAYOUT_MARKER_FILE,
  PACKAGED_CLI_MAIN,
  PACKAGED_LAUNCHER_EXE,
  PACKAGED_LAUNCHER_MAIN,
  PACKAGED_SERVER_MAIN,
  PACKAGED_SKILL_FILE,
  PACKAGED_UV_DIR,
  PACKAGED_UV_EXE,
  PACKAGED_VC_DIR,
} from '../../apps/server/src/runtime-layout.ts';
import {
  systemFolderOf,
  VC_RUNTIME_FILES,
} from '../../packages/infra/src/engine/install/vc-runtime.ts';

/** The top-level folders of the output, as `packagedLayout` expects them next to `server/`. */
export const OUT_FOLDERS = [
  'server',
  'migrations',
  'web',
  'node_modules',
  'node',
  'engine',
  'uv',
  PACKAGED_VC_DIR,
  'shell',
] as const;

/** Where the marker lives: inside the bundle folder, where `detectRuntimeLayout` looks. */
const SERVER_FOLDER = 'server';
/** The shell's bundle folder. */
const SHELL_FOLDER = 'shell';

/**
 * `node.exe` 26 of the release, by version: sha256 of the Windows x64 `node.exe` as nodejs.org
 * publishes it (`SHASUMS256.txt`, line `win-x64/node.exe`). The lockfile pins the *zip* of the
 * runtime (`sha256-…` of `node-v26.12.0-win-x64.zip`), not the exe inside, so the exe's own
 * digest is kept here; a version bump without a new line here stops the build.
 */
export const NODE_EXE_SHA256: Readonly<Record<string, string>> = {
  '26.12.0': '1a14457b043fe82fd2fc027959595e91d138a8185c7ca6c02c15c16632b51aa4',
};

/** A file fetched from `url` and kept only when its bytes hash to `sha256`. */
export interface PinnedFile {
  readonly url: string;
  readonly sha256: string;
}

/** uv's release the bundle carries: the Windows x64 zip and the two licence texts of its tag, each by sha256. */
export interface UvPin {
  readonly version: string;
  readonly zip: PinnedFile;
  /** The licence files, kept beside `uv.exe` (redistribution keeps the notice), by their file name. */
  readonly licences: Readonly<Record<string, PinnedFile>>;
}

const UV_VERSION = '0.13.7';

/**
 * uv 0.13.7 as Astral publishes it (the release's own `.sha256` agrees with the zip's digest here). The engine install runs
 * this copy from `resources/uv`, so a PC needs no uv of its own. A new version is a new pin and a new line in the notice.
 */
export const UV_PIN: UvPin = {
  version: UV_VERSION,
  zip: {
    url: `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-x86_64-pc-windows-msvc.zip`,
    sha256: '0cdc5b38fe5a8168ed6a25814f5ba43c21d313dd3187314fccb37b7cec46e021',
  },
  licences: {
    'LICENSE-MIT': {
      url: `https://raw.githubusercontent.com/astral-sh/uv/${UV_VERSION}/LICENSE-MIT`,
      sha256: '860e3d7a86b84e6a7012c7a635fc64df475cebc6cce34dfeb73a5982ec58176c',
    },
    'LICENSE-APACHE': {
      url: `https://raw.githubusercontent.com/astral-sh/uv/${UV_VERSION}/LICENSE-APACHE`,
      sha256: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
    },
  },
};

/** One file of a bundled package, or the whole package when `include` is absent. */
export interface PackageSpec {
  /** The package name as `node_modules/<name>` holds it (scope included). */
  readonly name: string;
  /**
   * Paths relative to the package that ship: a file or a folder (all of it). Absent: the whole
   * package without its own `node_modules`.
   */
  readonly include?: readonly string[];
}

/**
 * The minimal `node_modules` the server needs next to its bundle: sharp cannot be bundled (a
 * native binding loaded by name), so it ships as files. sharp keeps its
 * package.json (the loader reads it) and `dist/`; the Windows x64 binding keeps its three
 * library files; its three pure-JS dependencies ship whole. LICENSE files go along: libvips is
 * LGPL.
 */
export const SHARP_PACKAGES: readonly PackageSpec[] = [
  { name: 'sharp', include: ['package.json', 'LICENSE', 'dist'] },
  { name: '@img/colour' },
  { name: 'detect-libc' },
  { name: 'semver' },
  {
    name: '@img/sharp-win32-x64',
    include: ['package.json', 'LICENSE', 'index.cjs', 'versions.json', 'lib'],
  },
];

/** Whether `rel` (a path relative to a package, any separator; empty = the package itself) ships under `spec`. */
export const isShipped = (spec: PackageSpec, rel: string): boolean => {
  const parts = rel.split(/[\\/]/).filter((part) => part !== '');
  if (parts[0] === 'node_modules') return false; // pnpm's own links, never ours to ship
  if (spec.include === undefined) return true;
  const path = parts.join('/');
  // The package root and a folder on the way to an included path are walked too.
  return (
    path === '' ||
    spec.include.some(
      (entry) => path === entry || path.startsWith(`${entry}/`) || entry.startsWith(`${path}/`),
    )
  );
};

/** What the bundler builds: an entry name (the file `<name>.mjs` in `server/`) and its source. */
export interface BundleEntry {
  readonly name: string;
  /** Absolute path of the TypeScript entry. */
  readonly input: string;
}

/** The shell's two bundles: the main process as ESM, the preload as CJS, both in `<out>/shell/`. */
export interface ShellBundle {
  /** `<out>/shell`. */
  readonly dir: string;
  /** The main process: `main.mjs`. */
  readonly main: BundleEntry;
  /** The preload script: `preload.cjs` (a sandboxed preload cannot be an ES module). */
  readonly preload: BundleEntry;
  /** The studio's Inter files, copied to `<shell>/fonts` for the pages the shell draws itself (`shell-look.ts` reads them there). */
  readonly fonts: FolderCopy;
}

/** A folder copied as is (the migrations; the SPA is built straight into place). */
export interface FolderCopy {
  readonly from: string;
  readonly to: string;
}

/** One file copied as it is: `onart.exe` and `SKILL.md`, which ship beside `cli.mjs`. */
export type FileCopy = FolderCopy;

/** What of `engines/comfy` ships: the installer's named files and the pins file. */
export const ENGINE_FILES = [...RESOURCE_FILES, PINS_FILE];
/** The folder of the per-file lists the pins are checked against; it ships whole. */
export const ENGINE_LISTS_DIR = FILE_LISTS_DIR;
/** The custom-node folder that ships whole, tests and caches aside. */
export const ENGINE_DIR = RESOURCE_DIR;

/** Everything the build writes, as paths: the plan `steps.ts` carries out. */
export interface BuildPlan {
  readonly repoDir: string;
  readonly outDir: string;
  readonly version: string;
  /** The build id `/health` reports and the shell compares ({@link buildId}). */
  readonly build: string;
  readonly bundleDir: string;
  /** The three entries (the studio, its launcher, the CLI); chunks they share land beside them (see {@link BUNDLE_OPTIONS}). */
  readonly entries: readonly BundleEntry[];
  /** Absolute path and content of `runtime-layout.json`. */
  readonly marker: { readonly path: string; readonly content: string };
  /** The Electron shell's main process and preload (`apps/shell`). */
  readonly shell: ShellBundle;
  readonly migrations: FolderCopy;
  /** Where the SPA is built to: `<out>/web/dist`. */
  readonly webDist: string;
  /** Where the bundled `node.exe` goes. */
  readonly nodeExe: string;
  /** The tracked engine files (`engines/comfy`) and where they go: `<out>/engine`, the layout's `engineResources`. */
  readonly engine: FolderCopy;
  /** Where the sharp packages go: `<out>/node_modules`. */
  readonly nodeModules: string;
  /** The files that go beside `cli.mjs`: the skill and the command's launcher. */
  readonly cliFiles: readonly FileCopy[];
  /** uv: where it ships (`<out>/uv`) and the folder its downloads are kept in between builds (a gitignored cache of the repo). */
  readonly uv: { readonly dir: string; readonly cache: string };
  /** The Visual C++ runtime: where it ships (`<out>/vc`) and the build machine's system folder the three DLLs are copied from. */
  readonly vc: { readonly dir: string; readonly from: string };
}

/**
 * The marker's text. `detectRuntimeLayout` (the same file that reads it) accepts exactly
 * `{ layout: 'packaged', version, build }`; a test round-trips this through it.
 */
export const markerContent = (version: string, build: string): string =>
  `${JSON.stringify({ layout: 'packaged', version, build }, null, 2)}\n`;

/**
 * The id of one run of the script: `<version>+<UTC stamp>`, e.g. `0.0.0+20261017T120000Z`. Every
 * part of the bundle (server, launcher, shell) carries the one id the marker holds, so a server
 * left running from an earlier build is told apart from the shell that starts after an upgrade.
 */
export const buildId = (version: string, at: Date): string =>
  `${version}+${at
    .toISOString()
    .replace(/\.\d+Z$/, 'Z')
    .replaceAll(/[-:]/g, '')}`;

/** Lays out the plan for `repoDir`, `outDir` (both absolute), the studio `version` and its `build` id. */
export const buildPlan = (
  repoDir: string,
  outDir: string,
  version: string,
  build: string,
): BuildPlan => {
  const bundleDir = join(outDir, SERVER_FOLDER);
  const entry = (name: string, ...path: string[]): BundleEntry => ({
    name,
    input: join(repoDir, ...path),
  });
  return {
    repoDir,
    outDir,
    version,
    build,
    bundleDir,
    entries: [
      // The output file names are `<name>.mjs`: the layout expects exactly these three.
      entry(basenameOf(PACKAGED_SERVER_MAIN), 'apps', 'server', 'src', 'main.ts'),
      entry(basenameOf(PACKAGED_LAUNCHER_MAIN), 'apps', 'server', 'src', 'launcher', 'main.ts'),
      entry(basenameOf(PACKAGED_CLI_MAIN), 'apps', 'cli', 'src', 'main.ts'),
    ],
    marker: { path: join(bundleDir, LAYOUT_MARKER_FILE), content: markerContent(version, build) },
    shell: {
      dir: join(outDir, SHELL_FOLDER),
      main: entry('main', 'apps', 'shell', 'src', 'main.ts'),
      preload: entry('preload', 'apps', 'shell', 'src', 'preload.ts'),
      fonts: {
        from: join(repoDir, 'apps', 'web', 'src', 'app', 'styles', 'fonts'),
        to: join(outDir, SHELL_FOLDER, 'fonts'),
      },
    },
    migrations: {
      from: join(repoDir, 'packages', 'infra', 'src', 'sqlite', 'migrations'),
      to: join(outDir, 'migrations'),
    },
    webDist: join(outDir, 'web', 'dist'),
    nodeExe: join(outDir, 'node', 'node.exe'),
    nodeModules: join(outDir, 'node_modules'),
    engine: { from: join(repoDir, 'engines', 'comfy'), to: join(outDir, 'engine') },
    cliFiles: [
      {
        from: join(repoDir, 'apps', 'cli', 'skill', 'onart', 'SKILL.md'),
        to: join(bundleDir, PACKAGED_SKILL_FILE),
      },
      {
        from: join(repoDir, 'apps', 'cli', 'launcher', 'onart.exe'),
        to: join(bundleDir, PACKAGED_LAUNCHER_EXE),
      },
    ],
    uv: { dir: join(outDir, PACKAGED_UV_DIR), cache: join(repoDir, '.cache', 'downloads') },
    vc: { dir: join(outDir, PACKAGED_VC_DIR), from: systemFolderOf() },
  };
};

/** `main.mjs` → `main`. */
const basenameOf = (file: string): string => file.replace(/\.mjs$/, '');

/**
 * The bundler's options that matter, as data (rolldown 1.2.14): ESM for Node, every `node:`
 * builtin external (`node:sqlite` too), sharp external (shipped as files). Shared chunks stay
 * in the bundle folder itself, never a subfolder: `import.meta.dirname` of
 * `runtime-layout.ts` is the folder of whichever file it ends up in, and the marker sits in
 * the bundle folder.
 */
export const BUNDLE_OPTIONS = {
  platform: 'node',
  external: ['sharp'],
  output: {
    format: 'esm',
    entryFileNames: '[name].mjs',
    chunkFileNames: 'chunk-[hash].mjs',
    sourcemap: false,
    minify: false,
  },
} as const;

/**
 * The shell's bundler options. `electron` stays external in both
 * (the main process imports it from Electron itself; a sandboxed preload may `require` only it).
 * The main process is an ES module, the preload CommonJS. Each is its own build, so no chunk is
 * shared across the two formats.
 */
export const SHELL_BUNDLE_OPTIONS = {
  platform: 'node',
  external: ['electron'],
  main: { format: 'esm', entryFileNames: '[name].mjs', chunkFileNames: 'chunk-[hash].mjs' },
  preload: { format: 'cjs', entryFileNames: '[name].cjs', chunkFileNames: 'chunk-[hash].cjs' },
  common: { sourcemap: false, minify: false },
} as const;

/**
 * The constants the bundler replaces in the shell: `ONART_AGENT` is `true` only
 * in the dev bundle `scripts/shell-dev.ts` writes (the repo's dev layout, later the agent API), and
 * `false` in the release bundle, which then carries neither the dev marker's reader as live code
 * nor the agent module. `bundleShell` defaults to `release`, so a forgotten argument fails closed.
 */
export const SHELL_DEFINES = {
  release: { ONART_AGENT: 'false' },
  dev: { ONART_AGENT: 'true' },
} as const;

/** The sharp release the file list was written for; `steps.ts` checks it. */
export const SHARP_VERSION = '0.35.5';

/** The files of the Windows x64 binding that must ship. */
const BINDING_LIBS = [
  `sharp-win32-x64-${SHARP_VERSION}.node`,
  'libvips-42.dll',
  'libvips-cpp-8.18.7.dll',
];

/** Files the finished output must hold (relative to it), checked at the end of the build. */
export const requiredFiles = (withWeb = true): string[] => {
  const binding = join('node_modules', '@img', 'sharp-win32-x64');
  return [
    ...[
      PACKAGED_SERVER_MAIN,
      PACKAGED_LAUNCHER_MAIN,
      PACKAGED_CLI_MAIN,
      PACKAGED_SKILL_FILE,
      PACKAGED_LAUNCHER_EXE,
      LAYOUT_MARKER_FILE,
    ].map((file) => join(SERVER_FOLDER, file)),
    PACKAGED_UV_EXE,
    ...Object.keys(UV_PIN.licences).map((file) => join(PACKAGED_UV_DIR, file)),
    ...VC_RUNTIME_FILES.map((file) => join(PACKAGED_VC_DIR, file)),
    join(SHELL_FOLDER, 'main.mjs'),
    join(SHELL_FOLDER, 'preload.cjs'),
    join('migrations', '001-studio-meta.sql'),
    ...REQUIRED_RESOURCES.map((file) => join('engine', file)),
    join('engine', 'requirements.lock'),
    ...(withWeb ? ['index.html', 'third-party.json'].map((file) => join('web', 'dist', file)) : []),
    join('node', 'node.exe'),
    join('node_modules', 'sharp', 'package.json'),
    join('node_modules', 'sharp', 'dist', 'index.mjs'),
    join('node_modules', 'sharp', 'dist', 'sharp.mjs'),
    join('node_modules', '@img', 'colour', 'package.json'),
    join('node_modules', 'detect-libc', 'package.json'),
    join('node_modules', 'semver', 'package.json'),
    ...['package.json', 'index.cjs', 'versions.json'].map((file) => join(binding, file)),
    ...BINDING_LIBS.map((file) => join(binding, 'lib', file)),
  ];
};

/**
 * Why `outDir` may not be written, or undefined when it may. Refused: a folder on C:,
 * the repo or a folder that holds it, the repo's sources, `data/` and `engines/`, and any non-empty folder this script did not make (it
 * leaves `server/runtime-layout.json`). `isEmpty` and `isOurs` come from the caller so the
 * rule stays testable.
 */
export const outDirProblem = (
  outDir: string,
  repoDir: string,
  state: { readonly exists: boolean; readonly empty: boolean; readonly ours: boolean },
): string | undefined => {
  const out = resolve(outDir);
  if (/^c:/i.test(out)) return `${out} is on C:: nothing of ours goes there`;
  const repo = resolve(repoDir);
  const folder = (path: string): string => `${path.toLowerCase().replace(/[\\/]+$/, '')}${sep}`;
  const inside = (outer: string, inner: string): boolean => folder(inner).startsWith(folder(outer));
  if (inside(out, repo)) return `${out} holds the repo`;
  if (inside(join(repo, 'apps'), out) || inside(join(repo, 'packages'), out)) {
    return `${out} lies in the repo's source`;
  }
  if (inside(join(repo, 'data'), out) || inside(join(repo, 'engines'), out)) {
    return `${out} lies in the repo's data or engines folder`;
  }
  if (state.exists && !state.empty && !state.ours) {
    return `${out} is not empty and is not a bundle this script wrote (no ${join(SERVER_FOLDER, LAYOUT_MARKER_FILE)})`;
  }
  return undefined;
};

/**
 * The node version pinned by the repo: `devEngines.runtime.version` of the root package.json,
 * which must also be the runtime the lockfile resolves (`node@runtime:<version>:`). Returns
 * an error text, or the version.
 */
export const pinnedNodeVersion = (
  rootPackage: unknown,
  lockfileText: string,
): { readonly version: string } | { readonly error: string } => {
  const runtime = (
    rootPackage as { devEngines?: { runtime?: { name?: string; version?: string } } }
  ).devEngines?.runtime;
  const version = runtime?.version;
  if (runtime?.name !== 'node' || version === undefined) {
    return { error: 'package.json devEngines.runtime does not pin a node version' };
  }
  if (!lockfileText.includes(`\n  node@runtime:${version}:`)) {
    return { error: `pnpm-lock.yaml does not resolve node@runtime:${version}` };
  }
  if (NODE_EXE_SHA256[version] === undefined) {
    return {
      error: `no sha256 of node.exe ${version} in NODE_EXE_SHA256 (scripts/build-app/plan.ts)`,
    };
  }
  return { version };
};

/** Where pnpm keeps the unpacked `node.exe` of the runtime pin, under the repo. */
export const storeNodeExe = (repoDir: string, version: string): string =>
  join(
    repoDir,
    'node_modules',
    '.pnpm',
    `node@runtime+${version}`,
    'node_modules',
    'node',
    'node.exe',
  );

/** Spellings of the repo path no shipped text file may contain (forward, back, doubled, WSL). */
export const repoPathNeedles = (repoDir: string): string[] => {
  const win = repoDir.replaceAll('/', '\\');
  const forward = win.replaceAll('\\', '/');
  const wsl = /^([a-z]):\\/i.exec(win);
  const needles = [win, win.replaceAll('\\', '\\\\'), forward];
  if (wsl?.[1] !== undefined) needles.push(`/mnt/${wsl[1].toLowerCase()}${forward.slice(2)}`);
  return needles.map((needle) => needle.toLowerCase());
};
