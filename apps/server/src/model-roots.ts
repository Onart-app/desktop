import { homedir } from 'node:os';
import { join } from 'node:path';

import type { StudioConfig } from './config.ts';
import type { ModelRoot } from '@onart/core';

/**
 * Comfy Desktop's two model folders on this PC. They are no model root of the studio: it never reads, lists or hands them to its
 * engine, and nothing of ours is written there; the path guards (`output-root.ts`, `paths-policy.ts`) only keep a folder of the
 * studio's out of them.
 */
export const comfyDesktopFolders = (): string[] => [
  join(homedir(), 'Documents', 'ComfyUI', 'models'),
  join(homedir(), 'ComfyUI-Shared', 'models'),
];

/**
 * The studio's one model folder: `paths.models`, else the app's own models folder (`modelsHome`). Models live nowhere else: the
 * catalogs read it, the downloads land in it, and it is the only folder the engine is told about.
 */
export const modelRoots = ({ paths, modelsHome }: StudioConfig): string[] => {
  const folder = paths.models ?? modelsHome;
  return folder === undefined ? [] : [folder];
};

/**
 * The config values the model folder comes from, as one string: it differs exactly when {@link catalogRoots} could answer another
 * list. Plain values, no file system call, so a caller can compare it on every settings change.
 */
export const modelRootsKey = ({ paths, modelsHome, guardedDrive }: StudioConfig): string =>
  JSON.stringify([paths.models, modelsHome, guardedDrive]);

/** Whether a path is on the drive nothing of ours goes on (`config.guardedDrive`; none for an installed app). */
export const onGuardedDrive = (path: string, guarded: string | undefined): boolean =>
  guarded !== undefined && path.toLowerCase().startsWith(guarded.toLowerCase());

/**
 * The roots the model-file catalog reads: the models folder ({@link modelRoots}), read-only when it is on the guarded drive (the
 * system drive in the repo's studio), where nothing of ours is written.
 */
export const catalogRoots = (config: StudioConfig): ModelRoot[] =>
  modelRoots(config).map((path) => ({
    path,
    readOnly: onGuardedDrive(path, config.guardedDrive),
  }));

/**
 * The first root that is not read-only: where a download lands. The one pick of it — the model files, the LoRA and LLM downloads,
 * the settings' `pathsInForce`, the drop folder and the deletes' own root all ask here, so a file the studio downloaded is always
 * one it may delete.
 */
export const firstWritable = <R extends { readonly readOnly: boolean }>(
  roots: readonly R[],
): R | undefined => roots.find((root) => !root.readOnly);

/**
 * The studio's own download root: the first writable catalog root, the only one its holding folder writes into. `undefined` when
 * the models folder is read-only (on the guarded drive).
 */
export const downloadRoot = (config: StudioConfig): ModelRoot | undefined =>
  firstWritable(catalogRoots(config));

/**
 * The folder «Відкрити теку» opens and a LoRA is dropped into: `loras.dropFolder` of
 * the config, else the `loras` of the first root the studio writes to (the one its downloads land in: `paths.models`, else the app's
 * own models folder). That folder is one of the scanned `loraFolders`, so the engine sees what is dropped there.
 */
export const loraDropFolder = (config: StudioConfig): string =>
  config.loras.dropFolder ??
  join(downloadRoot(config)?.path ?? modelRoots(config)[0] ?? '', 'loras');

/**
 * The `loras` folders the catalog scans, in search order: each model root's, then the drop
 * folder when it is none of them. The first folder holding a name wins, as in ComfyUI.
 */
export const loraFolders = (config: StudioConfig): string[] => {
  const folders = modelRoots(config).map((root) => join(root, 'loras'));
  const drop = loraDropFolder(config);
  return folders.some((folder) => folder.toLowerCase() === drop.toLowerCase())
    ? folders
    : [...folders, drop];
};
