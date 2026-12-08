/**
 * The pure half of the scripted install and uninstall check:
 * the command lines, the registry names, the parsing of `reg query`, the guard on the scratch folder
 * and the comparison of two file trees. Nothing here touches the disk, the registry or a process, so
 * `plan.test.ts` can pin all of it; `steps.ts` does the work.
 */
import { join, resolve, sep } from 'node:path';

import { PROGRAM_FOLDER } from '../../packages/contracts/src/install-folders.ts';
import { STAGE_PACKAGE_NAME } from '../build-installer/plan.ts';

/** The consent flag: the check writes HKCU keys and a Start Menu shortcut on this PC. */
export const CONSENT_FLAG = 'with-consent';

/** The registry key of the autostart values (Electron's `setLoginItemSettings`). */
export const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';

/** The registry key the installer writes its uninstall entries under (per-user installs). */
export const UNINSTALL_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';

/** The Run value the check plants to prove the uninstaller removes the install's autostart. */
export const PLANTED_RUN_NAME = 'OnartInstallerCheck';

/** The Run value of another program the check plants to prove the uninstaller leaves it. */
export const DECOY_RUN_NAME = 'OnartInstallerCheckDecoy';

/** One uninstall entry as `reg query` shows it. */
export interface UninstallEntry {
  /** The key's last segment (a GUID for electron-builder). */
  readonly key: string;
  readonly displayName: string;
  readonly installLocation: string;
}

/** The folders of one check run, all under one scratch folder. */
export interface CheckLayout {
  readonly scratch: string;
  /** The stand-in data dir; the guards must leave it byte for byte. */
  readonly dataDir: string;
  /** The Onart folder a fresh install is given (`/D=`): the program goes into its `app`. */
  readonly onartDir: string;
  /** Where the program is installed: the Onart folder's `app`. */
  readonly installDir: string;
  /** A non-empty folder that holds no Onart: the installer must refuse it. */
  readonly foreignDir: string;
  /** A folder of another program, named in the decoy Run value. */
  readonly otherDir: string;
}

/** The layout for `scratch` (absolute). */
export const checkLayout = (scratch: string): CheckLayout => ({
  scratch,
  dataDir: join(scratch, 'data'),
  onartDir: join(scratch, 'Onart'),
  installDir: join(scratch, 'Onart', PROGRAM_FOLDER),
  foreignDir: join(scratch, 'foreign'),
  otherDir: join(scratch, 'other'),
});

/**
 * Why `scratch` may not host the check, or undefined: it must lie under `<repo>\.cache\tmp`
 * (never C:, never beside user data) and must not exist yet or be empty, so deleting it at the end
 * can only delete what the check made.
 */
export const scratchProblem = (
  scratch: string,
  repoDir: string,
  state: { readonly exists: boolean; readonly empty: boolean },
): string | undefined => {
  const path = resolve(scratch);
  if (/^c:/i.test(path)) return `${path} is on C:: nothing of ours goes there`;
  const root = `${resolve(repoDir, '.cache', 'tmp').toLowerCase()}${sep}`;
  if (!`${path.toLowerCase()}${sep}`.startsWith(root) || `${path.toLowerCase()}${sep}` === root) {
    return `${path} is not a folder under ${root}`;
  }
  return state.exists && !state.empty ? `${path} exists and is not empty` : undefined;
};

/**
 * The arguments of a silent per-user install with `dir` as its Onart folder (the program goes into its `app`), or into
 * the installer's own default Onart folder when `dir` is undefined; a registered install is updated where it is, whatever
 * `dir` says. `/D=` must come last and unquoted (NSIS reads the rest of the command line, spaces included);
 * `/currentuser` pins the per-user mode so an earlier per-machine install can not redirect the run.
 */
export const installArgs = (dir: string | undefined, updated = false): string[] => [
  '/S',
  '/currentuser',
  ...(updated ? ['--updated'] : []),
  ...(dir === undefined ? [] : [`/D=${dir}`]),
];

/**
 * The arguments of the uninstaller, silent and synchronous: `_?=<dir>` makes it run in place and
 * the caller wait for it (the stock copy-to-temp and exit would return at once).
 */
export const uninstallArgs = (dir: string): string[] => ['/S', `_?=${dir}`];

/** The Run value data Electron writes for a login item: the quoted executable, then the arguments. */
export const runValueData = (exe: string, dataDir: string): string =>
  `"${exe}" --data-dir "${dataDir}"`;

/** The name of the installer-store folder: `<package>-updater`, the stage package's name before the suffix. */
export const UPDATER_FOLDER = `${STAGE_PACKAGE_NAME}-updater`;

/**
 * The folder electron-builder's NSIS template copies the installer into, `%LOCALAPPDATA%\<package>-updater`
 * (`APP_INSTALLER_STORE_FILE`, 142 MB on C:): `guards.nsh` `customInstall` must leave none.
 */
export const updaterDir = (localAppData: string): string => join(localAppData, UPDATER_FOLDER);

/** The Start Menu shortcut a per-user install makes: `<appdata>\Microsoft\Windows\Start Menu\Programs\<product>.lnk`. */
export const startMenuLink = (appData: string, product: string): string =>
  join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${product}.lnk`);

/** The values of `reg query <key>` output as name → data (any type); keys and blank lines are skipped. */
export const parseRegValues = (output: string): Record<string, string> => {
  const values: Record<string, string> = {};
  for (const line of output.split(/\r?\n/)) {
    const match = /^ {4}(.+?) {4}REG_\w+(?: {4}(.*))?$/.exec(line);
    if (match?.[1] !== undefined) values[match[1]] = match[2] ?? '';
  }
  return values;
};

/**
 * The uninstall entries of `reg query <UNINSTALL_KEY> /s` output: one per subkey with its
 * `DisplayName` and `InstallLocation` (empty when absent).
 */
export const parseUninstallEntries = (output: string): UninstallEntry[] => {
  const entries: UninstallEntry[] = [];
  let current: { key: string; values: string[] } | undefined;
  const flush = (): void => {
    if (current === undefined) return;
    const values = parseRegValues(current.values.join('\n'));
    entries.push({
      key: current.key,
      displayName: values.DisplayName ?? '',
      installLocation: values.InstallLocation ?? '',
    });
  };
  for (const line of output.split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) {
      flush();
      current = { key: line.trim().split('\\').at(-1) ?? '', values: [] };
    } else if (current !== undefined) current.values.push(line);
  }
  flush();
  return entries.filter((entry) => entry.displayName !== '' || entry.installLocation !== '');
};

/** A tree as path (forward slashes, relative) → sha256 of the file; a folder is `dir`. */
export type TreeHash = ReadonlyMap<string, string>;

/** How two trees differ; each list is sorted. */
export interface TreeDiff {
  readonly added: string[];
  readonly removed: string[];
  readonly changed: string[];
}

/** Compares two trees path by path and hash by hash. */
export const diffTrees = (before: TreeHash, after: TreeHash): TreeDiff => ({
  added: [...after.keys()].filter((path) => !before.has(path)).sort(),
  removed: [...before.keys()].filter((path) => !after.has(path)).sort(),
  changed: [...before.keys()]
    .filter((path) => after.has(path) && after.get(path) !== before.get(path))
    .sort(),
});

/** Whether the diff is empty. */
export const sameTree = (diff: TreeDiff): boolean =>
  diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;

/** The diff as one line, `+a -b ~c` with the first few paths, for a report. */
export const describeDiff = (diff: TreeDiff): string =>
  [
    ...diff.added.slice(0, 5).map((path) => `+${path}`),
    ...diff.removed.slice(0, 5).map((path) => `-${path}`),
    ...diff.changed.slice(0, 5).map((path) => `~${path}`),
  ].join(' ');
