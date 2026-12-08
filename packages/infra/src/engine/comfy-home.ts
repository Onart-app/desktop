import { basename, dirname } from 'node:path';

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
