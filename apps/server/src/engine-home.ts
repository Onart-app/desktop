import { basename, dirname, join, resolve } from 'node:path';

import { AppError } from '@onart/contracts';
import { isComfyHomeName, readEngineInstall, rootOfHome } from '@onart/infra';

import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';

/**
 * The folder ComfyUI is installed in: `paths.engine` of the config, else
 * the runtime layout's default. The installer, the engine slot and the install record all ask
 * this one function, with the config in force, so a changed `paths.engine` is followed at once.
 */
export const engineHomeOf = (config: StudioConfig, layout: RuntimeLayout): string =>
  config.paths.engine ?? layout.engineHome(config.dataDir);

export { isComfyHomeName, rootOfHome };

/** The name of the folder ComfyUI's builds go in inside the Onart folder (`<Onart folder>\engines`). */
export const ENGINES_FOLDER = 'engines';

/** Whether `folder` is named as the engines folder of an Onart folder ({@link ENGINES_FOLDER}, any case). */
export const isEnginesFolder = (folder: string): boolean =>
  basename(folder).toLowerCase() === ENGINES_FOLDER;

/**
 * The other end of an Onart folder's two layouts for the engines' root `root`: the Onart folder for its `engines` folder, the
 * `engines` folder for any other root; undefined when that end is a drive's top, which is never a root of ours. Builds of the older
 * layout (or of a copy on the newer one) stand there: they are spared, taken and offered as the root's own are.
 */
export const otherLayoutRoot = (root: string): string | undefined => {
  const own = resolve(root);
  const other = isEnginesFolder(own) ? dirname(own) : join(own, ENGINES_FOLDER);
  return dirname(other) === other ? undefined : other;
};

/**
 * The engines' root (the folder that holds both engines): the parent of ComfyUI's home when the home's name is ours, else the
 * layout's engines folder. llama.cpp lives in `<root>\llama`; ask it at each use, a change of `paths.engine` moves it live.
 */
export const enginesRootOf = (config: StudioConfig, layout: RuntimeLayout): string =>
  enginesRootAt(engineHomeOf(config, layout), layout, config.dataDir);

/** The engines' root a ComfyUI `home` stands in ({@link enginesRootOf} for any home, not only the one in force). */
export const enginesRootAt = (home: string, layout: RuntimeLayout, dataDir: string): string =>
  rootOfHome(home) ?? layout.enginesDir(dataDir);

/**
 * The engines' root the studio shares with the other copy of Onart on this PC, where the root's record of the configs that share
 * it lives: the parent of the home in force when the config names one (`paths.engine`), else the installed app's own engine folder
 * (a copy on its default folder is listed there too). A repo checkout with no home named has none: its folder is no root of ours.
 */
export const sharedRootOf = (config: StudioConfig, layout: RuntimeLayout): string | undefined =>
  config.paths.engine !== undefined || layout.mode === 'packaged'
    ? layout.enginesDir(config.dataDir, config.paths.engine)
    : undefined;

/**
 * The folder the «Рушій» row names, weighs and opens: the engines' root, or ComfyUI's home itself when its name is not ours (then
 * llama.cpp stays in the layout's folder and the row keeps showing today's folder).
 */
export const engineFolderShownOf = (config: StudioConfig, layout: RuntimeLayout): string => {
  const home = engineHomeOf(config, layout);
  return rootOfHome(home) ?? home;
};

/**
 * The install record of the engine at `home`, or undefined when nothing usable is installed there (no record, or files of it
 * gone). Any other failure is thrown.
 */
export const installedEngine = async (
  home: string,
): Promise<Awaited<ReturnType<typeof readEngineInstall>> | undefined> => {
  try {
    return await readEngineInstall(home);
  } catch (error) {
    if (error instanceof AppError && error.code === 'ENGINE_UNAVAILABLE') return undefined;
    throw error;
  }
};
