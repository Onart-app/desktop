import { writeModelPaths } from '@onart/infra';

import { loraFolders, modelRoots } from './model-roots.ts';

import type { StudioConfig } from './config.ts';

/**
 * The model folders ComfyUI is told about, from the same helpers the LoRA catalog scans
 * (`model-roots.ts`), so the engine and the catalog never disagree.
 */
export const engineModelFolders = (
  config: StudioConfig,
): { roots: string[]; extraLoraFolders: string[] } => {
  const roots = modelRoots(config);
  // loraFolders = each root's `loras`, then the drop folder when it is none of them
  return { roots, extraLoraFolders: loraFolders(config).slice(roots.length) };
};

/**
 * The hook that runs before every engine start: renders `extra_model_paths.yaml` from the
 * config as it is at that moment and writes it atomically to `file` (the engine's own folder;
 * the user's model folders are only listed, never written).
 */
export const makeWriteEngineModelPaths =
  (file: string, customNodes: string, config: () => StudioConfig) => (): Promise<void> =>
    writeModelPaths(file, { ...engineModelFolders(config()), customNodes });
