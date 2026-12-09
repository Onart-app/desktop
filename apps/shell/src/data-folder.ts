/**
 * Where the shell finds the app's data folder, first match wins:
 * `--data-dir` (dev runs, tests, agents) → the pointer file `<install>\onart-data.json`, `{ "root": "D:\\Studio" }`
 * (the data folder is `<root>\data`) or an earlier build's `{ "dataDir": "E:\\..." }` → an earlier build's
 * `<install>\data` when it exists → for a program in `<Onart folder>\app`, `<Onart folder>\data` (the installer writes no
 * pointer: the layout says where), unless that folder is new while `<home>\Onart\data` holds the studio of an earlier build
 * (an update never opens an empty folder over the user's data) → `<home>\Onart\data`; made when missing. The pointer is read only in a packaged build
 * (`install` set: the exe's folder), so a dev run still needs `--data-dir`. The installer never
 * installs the pointer, so an uninstall or an upgrade keeps it (`scripts/build-installer`).

 * A pointer whose folder is missing, or that cannot be parsed or breaks the args rules (absolute,
 * local, not on C:), never starts an empty studio, which would look like lost projects: the caller
 * shows a box (`data-folder-box.ts`). The default folder is created when it is missing. The look is
 * synchronous ({@link DataFolderLookPort}): `main.ts` runs it in the main script's first tick, so
 * Electron's folders are set before Chromium fixes them. Nothing here imports Electron.
 */
import { basename, dirname, join } from 'node:path';

import { INSTALL_FOLDERS_FILE, PRODUCT_NAME, PROGRAM_FOLDER } from '@onart/contracts/light';

import { checkDataDir } from './args.ts';

import type { DataFolderLookPort } from './ports.ts';

/** The pointer file's name, in the install folder. */
export const POINTER_FILE = 'onart-data.json';

/** The data folder's name inside a root (`<root>\data`) and in an earlier build's install folder. */
const DATA_NAME = 'data';

/** Where the data folder came from. */
export type DataFolderSource = 'args' | 'pointer' | 'default';

/** The pointer file of the install folder `install`. */
export const pointerFile = (install: string): string => join(install, POINTER_FILE);

/** An earlier build's data folder, `<install>\data`: kept as it is when it exists and no pointer says otherwise. */
export const earlierDataDir = (install: string): string => join(install, DATA_NAME);

/** The data folder of the root `root`: the one place this process says "data is `<root>\data`". */
export const rootDataDir = (root: string): string => join(root, DATA_NAME);

/** The root a fresh install starts with: `<home>\Onart`. */
export const defaultRoot = (home: string): string => join(home, PRODUCT_NAME);

/**
 * The root whose data folder `dataDir` is (`<root>\data`); undefined when `dataDir` is named otherwise or lies on a drive's
 * top (`E:\data`: a whole drive is never a root, so such a folder keeps its `{ dataDir }` pointer): it has no root.
 */
const rootOfDataDir = (dataDir: string): string | undefined => {
  const parent = dirname(dataDir);
  return basename(dataDir).toLowerCase() === DATA_NAME && dirname(parent) !== parent
    ? parent
    : undefined;
};

/**
 * Why a pointer cannot start the studio. `missing`: it names `folder`, which is not there (an
 * unplugged drive, a folder renamed). `broken`: the file cannot be parsed or names a folder the
 * rules refuse (`message` says why).
 */
export type DataFolderProblem =
  | { readonly kind: 'missing'; readonly folder: string }
  | { readonly kind: 'broken'; readonly message: string };

/** The result of {@link resolveDataFolder}. */
export type DataFolderResolution =
  | { readonly kind: 'ready'; readonly dataDir: string; readonly source: DataFolderSource }
  | { readonly kind: 'unset'; readonly message: string }
  | { readonly kind: 'problem'; readonly problem: DataFolderProblem };

/** What {@link resolveDataFolder} is given. */
export interface ResolveInput {
  /** The checked `--data-dir`, or undefined when the flag is absent. */
  readonly explicit: string | undefined;
  /** The install folder of a packaged build; undefined in a dev run or a test (no pointer, no default). */
  readonly install: string | undefined;
  readonly look: DataFolderLookPort;
}

/**
 * The data folder `text` (the pointer file's content) names: `<root>\data` for a `root`, the folder itself for an earlier
 * build's `dataDir`; or why the file is no good.
 */
export const readPointer = (text: string): string | DataFolderProblem => {
  let parsed: unknown;
  try {
    // Notepad saves UTF-8 with a BOM, which JSON.parse refuses.
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return { kind: 'broken', message: `${POINTER_FILE} is not valid JSON` };
  }
  const named = typeof parsed === 'object' && parsed !== null ? parsed : {};
  const isRoot = 'root' in named;
  const dir = isRoot ? named.root : 'dataDir' in named ? named.dataDir : undefined;
  // the pointer is read only in an installed app, which keeps no guard on the system drive
  const checked = checkDataDir(dir, POINTER_FILE, { packaged: true });
  if (typeof checked !== 'string') return { kind: 'broken', message: checked.error };
  return isRoot ? rootDataDir(checked) : checked;
};

/**
 * The pointer file's content for the data folder `dataDir`: `{ root }` when it is `<root>\data` (the engine, the models and
 * the gallery follow the root), else an earlier build's `{ dataDir }`; both read back to the same folder.
 */
export const pointerText = (dataDir: string): string => {
  const root = rootOfDataDir(dataDir);
  return `${JSON.stringify(root === undefined ? { dataDir } : { root }, null, 2)}\n`;
};

/**
 * The Onart folder of the install folder `install`: its parent when the program lies in the Onart folder's program folder
 * (`<Onart folder>\app`, any case, not on a drive's top); undefined for any other install folder (an older layout's, which keeps
 * its root at `<home>\Onart`).
 */
const onartFolderOf = (install: string): string | undefined => {
  const parent = dirname(install);
  return basename(install).toLowerCase() === PROGRAM_FOLDER && dirname(parent) !== parent
    ? parent
    : undefined;
};

/**
 * The root the layout of the install folder `install` gives a fresh studio: the Onart folder when the program lies in its
 * `app` folder, else `<home>\Onart` (an older layout).
 */
export const layoutRoot = (install: string, home: string): string =>
  onartFolderOf(install) ?? defaultRoot(home);

/** The studio's database, the file that says a data folder holds the user's studio. */
export const STUDIO_DATABASE = 'studio.db';

/** Electron's resources folder in the install folder, where a fresh install leaves its handoff of the folders. */
const RESOURCES_FOLDER = 'resources';

/**
 * The data folder of a program in `<Onart folder>\app` with no pointer: the Onart folder's `data` when it holds the studio, or when
 * the installer's handoff is still there (a fresh install's first start); else `<home>\Onart\data` when it holds the studio (an
 * update of an earlier build whose program a person put in a folder named `app` while its data stayed at the old default), so an
 * update never opens a new empty folder over the user's data; else the Onart folder's `data`. Throws when a file cannot be checked.
 */
const programDataDir = (install: string, onart: string, look: DataFolderLookPort): string => {
  const own = rootDataDir(onart);
  if (look.isFile(join(own, STUDIO_DATABASE))) return own;
  if (look.isFile(join(install, RESOURCES_FOLDER, INSTALL_FOLDERS_FILE))) return own;
  const old = rootDataDir(defaultRoot(look.home));
  return look.isFile(join(old, STUDIO_DATABASE)) ? old : own;
};

/**
 * With no pointer: an earlier build's `<install>\data` as it is, else for a program in `<Onart folder>\app` its
 * {@link programDataDir}, else `<home>\Onart\data`; made when missing.
 */
const defaultFolder = (install: string, look: DataFolderLookPort): DataFolderResolution => {
  const earlier = earlierDataDir(install);
  let there: boolean;
  try {
    there = look.isFolder(earlier);
  } catch {
    // An earlier build's folder that cannot be checked: a new folder beside it would look like lost projects.
    return { kind: 'problem', problem: { kind: 'missing', folder: earlier } };
  }
  if (there) return { kind: 'ready', dataDir: earlier, source: 'default' };
  const onart = onartFolderOf(install);
  let dataDir = rootDataDir(layoutRoot(install, look.home));
  if (onart !== undefined) {
    try {
      dataDir = programDataDir(install, onart, look);
    } catch {
      // A disk that cannot be checked may hold the user's studio: a new empty folder would look like lost projects.
      return { kind: 'problem', problem: { kind: 'missing', folder: dataDir } };
    }
  }
  look.makeFolder(dataDir);
  return { kind: 'ready', dataDir, source: 'default' };
};

/**
 * Finds the data folder: `explicit`, else the pointer in `install`, else an earlier build's `<install>\data` when it is
 * there, else the layout's default (`defaultFolder`, created when missing). With neither a flag nor an install folder there is nothing to find:
 * `unset`, a plain message for stderr. Synchronous, on purpose (see the module comment).
 */
export const resolveDataFolder = (input: ResolveInput): DataFolderResolution => {
  const { explicit, install, look } = input;
  if (explicit !== undefined) return { kind: 'ready', dataDir: explicit, source: 'args' };
  if (install === undefined) {
    return { kind: 'unset', message: '--data-dir <dir> is required' };
  }
  let text: string | undefined;
  try {
    text = look.readText(pointerFile(install));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      kind: 'problem',
      problem: { kind: 'broken', message: `${POINTER_FILE} cannot be read: ${reason}` },
    };
  }
  if (text === undefined) return defaultFolder(install, look);
  const pointed = readPointer(text);
  if (typeof pointed !== 'string') return { kind: 'problem', problem: pointed };
  let there: boolean;
  try {
    there = look.isFolder(pointed);
  } catch {
    // A locked or failing drive: the folder cannot be checked, so the studio must not start on it.
    return { kind: 'problem', problem: { kind: 'missing', folder: pointed } };
  }
  return there
    ? { kind: 'ready', dataDir: pointed, source: 'pointer' }
    : { kind: 'problem', problem: { kind: 'missing', folder: pointed } };
};
