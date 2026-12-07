/**
 * The installer's guards, as data (the uninstaller must never wipe the
 * gallery). `guards.nsh` is the NSIS half: it deletes exactly the names listed here, so a name in
 * the installed folder that is on neither list fails the build (`unlistedEntries`) instead of being
 * left behind by the uninstaller or, worse, tempting someone to add `RMDir /r $INSTDIR`.
 * `guards.test.ts` holds the script and these lists equal.
 */
import { join } from 'node:path';

/** The include script electron-builder reads (`nsis.include`), next to this module. */
export const NSIS_INCLUDE = join(import.meta.dirname, 'guards.nsh');

/**
 * The files the installer puts at the top of the install folder: Electron's, plus the product
 * executable (named after the product, so it is built from `product`), without the uninstaller.
 */
export const installedFiles = (product: string): readonly string[] =>
  [
    'LICENSE.electron.txt',
    'LICENSES.chromium.html',
    `${product}.exe`,
    'chrome_100_percent.pak',
    'chrome_200_percent.pak',
    'd3dcompiler_47.dll',
    'dxcompiler.dll',
    'dxil.dll',
    'ffmpeg.dll',
    'icudtl.dat',
    'resources.pak',
    'snapshot_blob.bin',
    'v8_context_snapshot.bin',
    'vk_swiftshader.dll',
    'vk_swiftshader_icd.json',
    'vulkan-1.dll',
  ] as const;

/**
 * The files the installer's own script writes into the install folder, which `win-unpacked` does not hold: the uninstaller's
 * icon (the stock script installs it and names it as the uninstall entry's icon). The uninstaller deletes them by name like
 * {@link installedFiles}; one left behind made the folder "full" for a reinstall.
 */
export const INSTALLER_WRITTEN_FILES: readonly string[] = ['uninstallerIcon.ico'];

/** The two folders of the install folder the uninstaller removes with everything in them. */
export const INSTALLED_FOLDERS: readonly string[] = ['locales', 'resources'];

/**
 * The shell's pointer to the root: `<install>\onart-data.json` `{root}` (an earlier build's
 * `{dataDir}`), written by the app, never by the installer. The data, engine, models and gallery live under the
 * root, outside the install folder, so this pointer is the only thing the app keeps beside the executable. It is not
 * in {@link installedFiles}, so an uninstall and an upgrade leave it, and a folder holding it is still an earlier
 * install for a reinstall ({@link KEPT_FILES}).
 * `guards.test.ts` holds this name equal to the shell's `POINTER_FILE`.
 */
export const POINTER_FILE = 'onart-data.json';

/** The files an uninstall keeps by design; a reinstall into a folder that holds only these is accepted (`guards.nsh` rule 4). */
export const KEPT_FILES: readonly string[] = [POINTER_FILE];

/** The uninstaller the installer writes beside the product executable. */
export const uninstallerName = (product: string): string => `Uninstall ${product}.exe`;

/**
 * The names in `entries` (the top level of `win-unpacked`) that the uninstaller would not remove:
 * a different Electron may add a file, and the guard must see it before a lead's folder keeps it.
 */
export const unlistedEntries = (entries: readonly string[], product: string): string[] => {
  const known = new Set([...installedFiles(product), ...INSTALLED_FOLDERS]);
  return entries.filter((name) => !known.has(name)).sort();
};
