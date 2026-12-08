/**
 * What the install writes in the program folder, and how long the Onart folder may be for the deepest of it to stay within the
 * Windows path limits. Pure; `steps.ts` lists the disk, `plan.ts` writes the figure into the include.
 */
import {
  INSTALL_FOLDERS_FILE,
  PROGRAM_FOLDER,
} from '../../packages/contracts/src/install-folders.ts';
import { PRODUCT_NAME } from '../../packages/contracts/src/product.ts';
import { WINDOWS_PATH_LIMIT } from '../../packages/infra/src/engine/install/deepest-path.ts';

import { INSTALLER_WRITTEN_FILES, uninstallerName } from './guards.ts';

/** The longest folder path Windows makes without the long-path prefix: `MAX_PATH` less room for an 8.3 name (248), less its closing NUL. */
export const WINDOWS_FOLDER_LIMIT = 247;

/** What the install writes in the program folder, as paths relative to it with backslashes: its files and its folders. */
export interface PackedPaths {
  readonly files: readonly string[];
  readonly folders: readonly string[];
}

/**
 * The files the installer writes in the program folder beside the packed ones, relative to it: the uninstaller, the files of the
 * stock script ({@link INSTALLER_WRITTEN_FILES}) and the handoff of a fresh install in `resources`.
 */
export const INSTALLER_WRITTEN_PATHS: readonly string[] = [
  uninstallerName(PRODUCT_NAME),
  ...INSTALLER_WRITTEN_FILES,
  `resources\\${INSTALL_FOLDERS_FILE}`,
];

/**
 * The longest Onart folder, in characters with no backslash at its end, under whose program folder (`<Onart folder>\app\`) every
 * one of `packed` stays within the Windows limits: the deepest file within {@link WINDOWS_PATH_LIMIT}, the deepest folder within
 * {@link WINDOWS_FOLDER_LIMIT}. The folder page refuses a longer one (`long`), so no file of the install fails half-way.
 */
export const longestOnartFolder = (packed: PackedPaths): number => {
  const below = (path: string): number => `\\${PROGRAM_FOLDER}\\${path}`.length;
  const within = (paths: readonly string[], limit: number): number =>
    paths.reduce((least, path) => Math.min(least, limit - below(path)), limit);
  return Math.min(
    within(packed.files, WINDOWS_PATH_LIMIT),
    within(packed.folders, WINDOWS_FOLDER_LIMIT),
  );
};
