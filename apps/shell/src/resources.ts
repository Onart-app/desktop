import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, sep } from 'node:path';

/** The two tray pictures by the taskbar theme they are drawn for. */
export interface TrayIcons {
  /** For a dark taskbar. */
  readonly dark: string;
  /** For a light taskbar. */
  readonly light: string;
}

/** The icon files of one folder (`web/dist/icons`, or the committed `web/public/icons`). */
const iconFiles = (icons: string): Pick<BundleResources, 'appIcon' | 'trayIcons'> => ({
  appIcon: join(icons, 'app.ico'),
  trayIcons: { dark: join(icons, 'tray-dark.png'), light: join(icons, 'tray-light.png') },
});

/** Where the bundle's parts are, derived from the folder the shell runs from. */
export interface BundleResources {
  /** `node.exe` 26 the launcher runs on. */
  readonly nodeExe: string;
  /** The launcher's entry. */
  readonly launcherMain: string;
  /** `runtime-layout.json`, the marker that holds the version and the build id. */
  readonly markerFile: string;
  /** The install folder (the resources folder's parent): holds `onart-data.json` and the default `data`. */
  readonly installDir: string;
  /** Where the short-lived box process keeps Electron's profile (`<resources>\boot`; an uninstall removes it with `resources`). */
  readonly bootDir: string;
  /** The window and taskbar icon: `web/dist/icons/app.ico`, 16 to 256 px, which every window the shell makes wears. */
  readonly appIcon: string;
  /**
   * The tray pictures: `tray-dark.png` (the white O, for a dark taskbar) and `tray-light.png` (the near-black O),
   * 16 px; `createFromPath` finds `@1.5x` and `@2x` beside each by name, so the tray is sharp at 125 to 200 % scaling and nothing is resized.
   */
  readonly trayIcons: TrayIcons;
  /**
   * The PNG the OS drag carries: the drag badge drawn at 2x from `drag-badge.svg`
   * (`web/dist/icons/drag-badge@2x.png`; the `@2x` makes Electron read it as 138 x 88 DIP, 276 x 176 px).
   */
  readonly dragIcon: string;
}

/**
 * The parts of an installed app next to the shell: `shellDir` is `<resources>/shell` (where
 * `main.mjs` sits); the server bundle, `node/node.exe` and the marker lie beside it, the way
 * `scripts/build-app` and the server's packaged runtime layout place them (a test of the build
 * plan holds the two in step).
 */
export const bundleResources = (shellDir: string): BundleResources => {
  const root = resolve(shellDir, '..');
  return {
    installDir: dirname(root),
    bootDir: join(root, 'boot'),
    nodeExe: join(root, 'node', 'node.exe'),
    launcherMain: join(root, 'server', 'launcher.mjs'),
    markerFile: join(root, 'server', 'runtime-layout.json'),
    ...iconFiles(join(root, 'web', 'dist', 'icons')),
    dragIcon: join(root, 'web', 'dist', 'icons', 'drag-badge@2x.png'),
  };
};

/**
 * The build id the bundle script stamped into the marker: what this shell expects
 * `/health` to report. Throws a plain error naming the file when it cannot be read. Synchronous:
 * `main.ts` reads it in the main script's first tick.
 */
export const readBuildId = (markerFile: string): string => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(markerFile, 'utf8'));
  } catch (error) {
    throw new Error(
      `cannot read the build id from ${markerFile}: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  const build =
    typeof parsed === 'object' && parsed !== null && 'build' in parsed ? parsed.build : undefined;
  if (typeof build !== 'string' || build === '') {
    throw new Error(`${markerFile} has no build id`);
  }
  return build;
};

/** The build id of a shell started from the repo's dev layout, and of the repo's own studio (`DEV_BUILD_ID` of the server). */
export const DEV_BUILD = 'dev';

/** The dev layout marker: written by `scripts/shell-dev.ts` beside the dev bundle's `shell/` folder, never by the release build. */
export const DEV_LAYOUT_FILE = 'dev-layout.json';

/** Where the dev bundles live, relative to the repo: `<repo>/.cache/shell-dev/<hash>/{shell, dev-layout.json}`. */
export const DEV_BUNDLES_DIR = ['.cache', 'shell-dev'] as const;

/**
 * Where the dev layout finds the repo's parts: the repo's own launcher and its pinned `node.exe`,
 * the dev icon set, the drag badge from the SPA build (else the committed one) and a `boot` folder for the box process.
 * `markerFile` is the dev marker (it holds the build id `dev`); `exists` tells whether a path is on disk (the SPA build may be missing).
 */
export const devResources = (
  repo: string,
  markerFile: string,
  exists: (path: string) => boolean = existsSync,
): BundleResources => {
  const builtIcons = join(repo, 'apps', 'web', 'dist', 'icons');
  const icons = exists(join(builtIcons, 'app.ico'))
    ? builtIcons
    : join(repo, 'apps', 'web', 'public', 'icons');
  return {
    installDir: repo,
    bootDir: join(repo, ...DEV_BUNDLES_DIR, 'boot'),
    nodeExe: join(repo, 'node_modules', '.bin', 'node.exe'),
    launcherMain: join(repo, 'apps', 'server', 'src', 'launcher', 'main.ts'),
    // The dev marker carries `build: "dev"` too, so `readBuildId` reads it like the packaged marker.
    markerFile,
    // the dev copy wears its own app icon and tray pictures (the committed set: `icons/dev`), so it is told from the installed app
    ...iconFiles(join(repo, 'apps', 'web', 'public', 'icons', 'dev')),
    dragIcon: join(icons, 'drag-badge@2x.png'),
  };
};

/** The resources a shell runs on, and whether they are the repo's dev layout. */
export interface ChosenResources {
  readonly resources: BundleResources;
  /** True for the dev layout: the shell then accepts the repo's `dev` studio build. */
  readonly dev: boolean;
}

/** Whether `inner` lies in `outer` (case-insensitive, Windows paths). */
const isInside = (outer: string, inner: string): boolean => {
  const folder = (path: string): string =>
    `${resolve(path)
      .toLowerCase()
      .replace(/[\\/]+$/, '')}${sep}`;
  return folder(inner).startsWith(folder(outer));
};

/** The marker's JSON as an object (`{}` for any other JSON), or a plain error naming the file. */
const parseMarker = (file: string, text: string): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `${file} is not JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
};

/** The marker's `repo`, or a plain error naming the file. */
const parseDevLayout = (file: string, text: string, shellDir: string): string => {
  const { layout, repo } = parseMarker(file, text);
  if (layout !== 'dev') throw new Error(`${file} does not say layout "dev"`);
  if (typeof repo !== 'string' || !isAbsolute(repo)) {
    throw new Error(`${file} has no absolute "repo"`);
  }
  // A marker only counts in the folder the dev script made for it: a copy elsewhere trusts no repo.
  if (!isInside(join(repo, ...DEV_BUNDLES_DIR), shellDir)) {
    throw new Error(
      `${file} names ${repo}, but the shell does not run from its ${join(...DEV_BUNDLES_DIR)}`,
    );
  }
  return resolve(repo);
};

/** What {@link shellResources} reads from the world. */
export interface ShellResourcesInput {
  /** `app.isPackaged`: an installed app never looks for the dev marker. */
  readonly packaged: boolean;
  /** Reads a text file; undefined when it is not there. */
  readonly readText: (file: string) => string | undefined;
  /** Whether a path exists (for {@link devResources}). */
  readonly exists?: (path: string) => boolean;
}

/** Reads a file as text, undefined when it does not exist. */
export const readTextIfThere = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

/**
 * The resources of this shell: the repo's dev layout only when the app is not
 * packaged and `<shellDir>/../dev-layout.json` exists; otherwise the release layout beside
 * `shellDir`. `main.ts` calls it only behind the build constant `ONART_AGENT`, so the release
 * bundle never reaches it and the bundler drops it with the marker's name. A marker that is broken, or that sits
 * outside `<repo>/.cache/shell-dev`, throws: a dev shell never falls back silently.
 */
export const shellResources = (shellDir: string, input: ShellResourcesInput): ChosenResources => {
  if (input.packaged) return { resources: bundleResources(shellDir), dev: false };
  const file = join(resolve(shellDir, '..'), DEV_LAYOUT_FILE);
  const text = input.readText(file);
  if (text === undefined) return { resources: bundleResources(shellDir), dev: false };
  const repo = parseDevLayout(file, text, resolve(shellDir));
  return { resources: devResources(repo, file, input.exists), dev: true };
};
