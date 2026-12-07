import { open, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { AppError, LocalModelsFileSchema, parseStored } from '@onart/contracts';
import { MODEL_EXTENSIONS } from '@onart/core';

import { writeAtomic } from '../files/atomic-file.ts';
import { sha256OfFile } from '../files/sha256-of-file.ts';
import { walkFiles } from '../files/walk-files.ts';
import { makeLoraFiles } from '../loras/lora-files.ts';
import { modelRootAnswers } from './model-files.ts';

import type { FoundLocalFile, LocalModelFiles, LocalModelStore } from '@onart/core';

const isModelName = (name: string): boolean => {
  const lower = name.toLowerCase();
  return MODEL_EXTENSIONS.some((extension) => lower.endsWith(extension));
};

/**
 * core's `LocalModelFiles` over node:fs: strictly read-only (a directory walk, the first bytes of a file, one pass to hash it). A root
 * that cannot answer (its drive is gone) rejects, so the caller keeps what it saw there instead of reading an empty folder.
 */
export const makeLocalModelFiles = (): LocalModelFiles => ({
  list: async (root, place) => {
    if (!(await modelRootAnswers(root))) {
      throw new AppError('INTERNAL', `The model folder ${root} does not answer`, {
        details: { path: root },
      });
    }
    const folder = join(root, place);
    const found: FoundLocalFile[] = [];
    for (const path of await walkFiles(folder, isModelName)) {
      const info = await stat(path).catch(() => undefined);
      if (info?.isFile() === true && info.size > 0) {
        found.push({
          root,
          place,
          file: relative(folder, path).replaceAll('/', '\\'),
          path,
          bytes: info.size,
          mtimeMs: Math.floor(info.mtimeMs),
        });
      }
    }
    return found;
  },
  header: (path) => makeLoraFiles().readHeader(path),
  head: async (path, bytes) => {
    const handle = await open(path, 'r');
    try {
      const buffer = new Uint8Array(bytes);
      const { bytesRead } = await handle.read(buffer, 0, bytes, 0);
      return buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  },
  hash: sha256OfFile,
});

/**
 * core's `LocalModelStore` as one JSON file (`data/cache/local-models.json`): replaced whole through a temp name, so a reader sees the
 * old list or the new one. A file that is not there or is not the list reads as none: the next scan makes it again.
 */
export const makeLocalModelStore = (path: string): LocalModelStore => ({
  read: async () => {
    const text = await readFile(path, 'utf8').catch(() => undefined);
    if (text === undefined) {
      return [];
    }
    try {
      const parsed = parseStored(LocalModelsFileSchema, JSON.parse(text));
      return parsed.success ? parsed.data.files : [];
    } catch {
      // a cache that is no JSON is rebuilt by the next scan; nothing of his is in it
      return [];
    }
  },
  write: (files) => writeAtomic(path, JSON.stringify({ version: 1, files })),
});
