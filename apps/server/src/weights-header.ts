import { variantFileName } from '@onart/contracts';
import { makeLoraFiles, makeModelFiles } from '@onart/infra';

import { locateWhole } from './model-presence.ts';

import type { InstalledHeader, ModelFiles, ModelRoot } from '@onart/core';

/**
 * The reader of an installed model file's safetensors header, over the model roots now in force: the file the engine would load for
 * the variant, whole by name and size (the one rule of presence), and only its first bytes, never written, never hashed. `undefined`
 * when the file is not whole here; rejects when it is but has no readable header.
 */
export const makeInstalledHeader =
  (
    roots: () => readonly ModelRoot[],
    files: Pick<ModelFiles, 'locate'> = makeModelFiles(),
    read: (path: string) => Promise<unknown> = (path) => makeLoraFiles().readHeader(path),
  ): InstalledHeader =>
  async (manifest, role, variant) => {
    const source = manifest.sources?.[role];
    const picked = source?.variants.find((one) => one.id === variant);
    if (source === undefined || picked === undefined) {
      return undefined;
    }
    const found = await locateWhole(files.locate, roots(), {
      folder: source.folder,
      name: variantFileName(picked),
      bytes: picked.bytes,
    });
    return found === undefined ? undefined : read(found.path);
  };
