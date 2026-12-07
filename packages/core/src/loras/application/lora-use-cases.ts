import { AppError, pathPairFromWindows } from '@onart/contracts';

import type { FolderOpener } from './ports.ts';
import type { LoraCatalog } from './lora-catalog.ts';
import type { LoraEntry, Manifest, ModelId, PathPair } from '@onart/contracts';

/** Answers `loras.list`: the catalog, judged against `model` when given. */
export type ListLoras = (input: { model?: ModelId | undefined }) => Promise<LoraEntry[]>;

/**
 * Builds `loras.list`. `manifests` finds a model's manifest (the adapter registry, in the
 * server).
 * @throws {AppError} `NOT_FOUND` for an unknown model.
 */
export const makeListLoras =
  (deps: { catalog: LoraCatalog; manifests: (id: ModelId) => Manifest | undefined }): ListLoras =>
  async ({ model }) => {
    if (model === undefined) {
      return deps.catalog.list();
    }
    const manifest = deps.manifests(model);
    if (manifest === undefined) {
      throw new AppError('NOT_FOUND', `No model ${model}`, { details: { model } });
    }
    return deps.catalog.list(manifest);
  };

/** Answers `loras.openFolder`: opens the drop folder and says which one. */
export type OpenLoraFolder = () => Promise<{ path: PathPair }>;

/**
 * Builds `loras.openFolder`: opens the one configured drop folder in the desktop's
 * file manager. The studio only opens it; dropping a file in is the user's own act.
 * @throws {AppError} `NOT_FOUND` when the folder does not exist.
 */
export const makeOpenLoraFolder =
  (deps: { opener: FolderOpener; dropFolder: string }): OpenLoraFolder =>
  async () => {
    await deps.opener.open(deps.dropFolder);
    return { path: pathPairFromWindows(deps.dropFolder) };
  };

/** Answers `loras.setTriggerWords`. */
export type SetLoraTriggerWords = (input: {
  name: string;
  triggerWords: string[];
}) => Promise<{ name: string; triggerWords: string[] }>;

/**
 * Builds `loras.setTriggerWords`: the user's own trigger words for a file; an empty list
 * forgets them.
 * @throws {AppError} `NOT_FOUND` when no such file is installed.
 */
export const makeSetLoraTriggerWords =
  (deps: { catalog: LoraCatalog }): SetLoraTriggerWords =>
  ({ name, triggerWords }) =>
    deps.catalog.setTriggerWords(name, triggerWords);
