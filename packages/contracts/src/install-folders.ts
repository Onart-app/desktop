import { z } from 'zod';

import { WindowsAbsolutePathSchema } from './paths.ts';

/**
 * The folder of the Onart folder the program is installed in (`<Onart folder>\app`): an install folder of this name takes its
 * data folder beside it (`<Onart folder>\data`) and its projects in `<Onart folder>\projects`.
 */
export const PROGRAM_FOLDER = 'app';

/** The heavy folder's default inside the Onart folder (`<Onart folder>\local`): it holds `engines` and `models`. */
export const HEAVY_FOLDER = 'local';

/**
 * The file a fresh install leaves in the program's `resources` folder: the two folders chosen in the installer, which the first
 * start reads once (to seed the engines and the models under the heavy folder) and deletes. An update writes none.
 */
export const INSTALL_FOLDERS_FILE = 'install-folders.json';

/** The installer's handoff ({@link INSTALL_FOLDERS_FILE}): the Onart folder and the folder for engines and models. */
export const InstallFoldersSchema = z.object({
  /** The Onart folder: the program in `app`, the data in `data`, the projects in `projects`. */
  onart: WindowsAbsolutePathSchema,
  /** The folder for engines and models (`engines`, `models` below it). */
  heavy: WindowsAbsolutePathSchema,
});
/** The installer's handoff of the two folders. */
export type InstallFolders = z.infer<typeof InstallFoldersSchema>;
