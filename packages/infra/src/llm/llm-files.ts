import { stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { sha256OfFile } from '../files/sha256-of-file.ts';
import { walkFiles } from '../files/walk-files.ts';
import { readFileHead } from './gguf-file.ts';

import type { LlmFileEntry, LlmFiles, LlmRoot } from '@onart/core';

const isGguf = (name: string): boolean => name.toLowerCase().endsWith('.gguf');

/** The entry of one file, or `undefined` when it is not a regular file any more. */
async function entryOf(
  path: string,
  llmDir: string,
  root: LlmRoot,
): Promise<LlmFileEntry | undefined> {
  const info = await stat(path).catch(() => undefined);
  if (info?.isFile() !== true) {
    return undefined;
  }
  return {
    path,
    id: relative(llmDir, path).replaceAll('\\', '/'),
    bytes: info.size,
    mtimeMs: Math.floor(info.mtimeMs),
    root,
  };
}

/**
 * core's `LlmFiles` over node:fs: strictly read-only. `scan` lists `<root>/llm/**\/*.gguf` of each
 * root in root order (a missing root or folder gives none; the ids use `/`), `headBytes` reads the start of a file,
 * `hash` streams it once. Nothing here writes, moves or deletes a model.
 */
export const makeLlmFiles = (): LlmFiles => ({
  scan: async (roots) => {
    const files: LlmFileEntry[] = [];
    for (const root of roots) {
      const llmDir = join(root.path, 'llm');
      for (const path of await walkFiles(llmDir, isGguf)) {
        const entry = await entryOf(path, llmDir, root);
        if (entry !== undefined) {
          files.push(entry);
        }
      }
    }
    return files;
  },
  headBytes: readFileHead,
  hash: sha256OfFile,
});
