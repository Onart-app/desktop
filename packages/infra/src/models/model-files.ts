import { lstat, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { engineFolders } from '../engine/model-paths.ts';
import { makeLoraFiles } from '../loras/lora-files.ts';

import type { ModelFiles } from '@onart/core';

const loraFiles = makeLoraFiles();

/**
 * Whether a model root can say a file is not in it: the folder stands, or it is plainly not there on a drive that is. A drive that is
 * gone, a link whose target is gone and any error other than «not found» cannot, and `locate` reads each of those as a missing file.
 */
export const modelRootAnswers = async (root: string): Promise<boolean> => {
  for (let at = root; ; at = dirname(at)) {
    const here = await lstat(at).then(
      () => true,
      (error: unknown) => ((error as NodeJS.ErrnoException).code === 'ENOENT' ? false : undefined),
    );
    if (here === true) {
      return stat(at).then(
        () => true,
        () => false,
      );
    }
    if (here === undefined || dirname(at) === at) {
      return false;
    }
  }
};

/**
 * core's `ModelFiles` over node:fs: strictly read-only, so a root that is not ours (Comfy
 * Desktop's models) is safe. `locate` stats `<root>/<folder>/<name>`, then the same name in the folder's aliases, as the engine
 * searches them (`engineFolders`; a link counts, as the engine follows it too); `hash` reads the whole file once, as the LoRA hash does.
 */
export const makeModelFiles = (): ModelFiles => ({
  locate: async (root, folder, name) => {
    for (const place of engineFolders(folder)) {
      const path = join(root, ...place.split('/'), name);
      const info = await stat(path).catch(() => undefined);
      if (info?.isFile() === true) {
        return { folder: place, path, sizeBytes: info.size, mtimeMs: Math.floor(info.mtimeMs) };
      }
    }
    return undefined;
  },
  hash: (path) => loraFiles.hash(path),
});
