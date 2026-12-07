import { basename, dirname } from 'node:path';

import { AppError } from '@onart/contracts';
import { readEngineInstall } from '@onart/infra';

import type { StudioConfig } from './config.ts';
import type { RuntimeLayout } from './runtime-layout.ts';

/**
 * The folder ComfyUI is installed in: `paths.engine` of the config, else
 * the runtime layout's default. The installer, the engine slot and the install record all ask
 * this one function, with the config in force, so a changed `paths.engine` is followed at once.
 */
export const engineHomeOf = (config: StudioConfig, layout: RuntimeLayout): string =>
  config.paths.engine ?? layout.engineHome(config.dataDir);

/** The names ComfyUI's home has in an engines root: `comfy`, or `comfy-v…` after an update built aside (the previous builds stay beside it). */
const COMFY_HOME_NAME = /^comfy(-v.+)?$/i;

/**
 * Whether `name` is a folder name ComfyUI's home takes inside an engines root. The one test the root, the picker and the
 * scan of a picked folder share.
 */
export const isComfyHomeName = (name: string): boolean => COMFY_HOME_NAME.test(name);

/**
 * The engines' root a ComfyUI home lies in: its parent when the home's name is ours ({@link isComfyHomeName}), else undefined (a home
 * the user made himself, wherever it is, has no root).
 */
export const rootOfHome = (home: string): string | undefined =>
  isComfyHomeName(basename(home)) ? dirname(home) : undefined;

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
