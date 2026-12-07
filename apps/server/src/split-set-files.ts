import { makeFinishedFiles } from '@onart/infra';

import type { GgufFile, LlmCatalog, SplitSetFiles } from '@onart/core';

/** A model root as a comparable key (letter case and a trailing slash do not tell two roots apart on Windows). */
const rootKey = (path: string): string => path.replace(/[\\/]+$/, '').toLowerCase();

/**
 * core's `SplitSetFiles` over the assistant's catalog and the disk: the `.gguf` files of the writable root `root` (the catalog's scan holds
 * the read-only roots too, which are never listed), each with the repo its origin names when its sha256 proves the studio downloaded it,
 * and a delete of one finished file.
 */
export const makeSplitSetFiles = (catalog: Pick<LlmCatalog, 'files'>): SplitSetFiles => ({
  list: async (root) =>
    (await catalog.files())
      .filter((file) => !file.root.readOnly && rootKey(file.root.path) === rootKey(root))
      .map((file): GgufFile => {
        const at = file.id.lastIndexOf('/');
        return {
          folder: at < 0 ? 'llm' : `llm/${file.id.slice(0, at)}`,
          name: file.id.slice(at + 1),
          bytes: file.bytes,
          repo: file.repo,
        };
      }),
  ...makeFinishedFiles(),
});
