import { statSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { HELPER_KIND_TABLE } from '@onart/core';

import { walkFiles } from '../files/walk-files.ts';

import type {
  HashRecord,
  HelperFolders,
  HelperKindSpec,
  LocalHelperFile,
  ModelRoot,
} from '@onart/core';
import type { HelperKind } from '@onart/contracts';

/** What `makeHelperFolders` reads. */
export interface HelperFoldersDeps {
  /** The model roots in the engine's search order, read at each scan (`paths.models` is live). */
  roots: () => readonly ModelRoot[];
  /** The records of the hash cache (keyed by lower-cased path); a record counts for a file of the same size and mtime, and nothing is hashed here. */
  hashes: () => Promise<Readonly<Record<string, HashRecord>>>;
}

/** Whether `name` is a weight file of the kind (by its extension). */
const isWeight = (spec: HelperKindSpec) => (name: string) =>
  spec.extensions.some((extension) => name.toLowerCase().endsWith(extension));

/** The hash a record holds for a file that has the same size and mtime, else `undefined`. */
const knownSha = (
  record: HashRecord | undefined,
  sizeBytes: number,
  mtimeMs: number,
): string | undefined =>
  record?.sizeBytes === sizeBytes && record.mtimeMs === mtimeMs ? record.sha256 : undefined;

/**
 * core's `HelperFolders`: every weight file below `<root>/<folder>` of each model root, read-only (a directory walk and one `stat` per
 * file; a link to a folder is not followed); and one named file of any folder, found by a `stat` per root. The first root holding a name is the copy the engine reads, so a later copy of the same
 * name is left out. The sha256 comes only from the hash cache.
 */
export function makeHelperFolders(deps: HelperFoldersDeps): HelperFolders {
  return {
    list: async (kind: HelperKind): Promise<LocalHelperFile[]> => {
      const spec = HELPER_KIND_TABLE[kind];
      const records = await deps.hashes();
      const seen = new Set<string>();
      const found: LocalHelperFile[] = [];
      for (const root of deps.roots()) {
        const base = join(root.path, ...spec.folder.split('/'));
        for (const path of await walkFiles(base, isWeight(spec))) {
          const file = relative(base, path).replaceAll('\\', '/');
          const info = await stat(path).catch(() => undefined);
          if (info?.isFile() !== true || seen.has(file.toLowerCase())) {
            continue;
          }
          seen.add(file.toLowerCase());
          found.push({
            kind,
            file,
            root: root.path,
            readOnly: root.readOnly,
            bytes: info.size,
            sha256: knownSha(records[path.toLowerCase()], info.size, Math.floor(info.mtimeMs)),
          });
        }
      }
      return found;
    },
    find: async (kind, folder, file): Promise<LocalHelperFile | undefined> => {
      const records = await deps.hashes();
      for (const root of deps.roots()) {
        const path = join(root.path, ...folder.split('/'), ...file.split('/'));
        const info = await stat(path).catch(() => undefined);
        if (info?.isFile() === true) {
          return {
            kind,
            folder,
            file,
            root: root.path,
            readOnly: root.readOnly,
            bytes: info.size,
            sha256: knownSha(records[path.toLowerCase()], info.size, Math.floor(info.mtimeMs)),
          };
        }
      }
      return undefined;
    },
  };
}

/**
 * Where the engine reads `file` (a path under `folder`, `/` between segments) from now: the first model root that holds it, as its folder
 * under a root and its size. Synchronous (one `stat` per root), because the lists of the model files are; `undefined` when no root holds it.
 */
export function placedHelper(
  roots: readonly ModelRoot[],
  folder: string,
  file: string,
): { readonly folder: string; readonly bytes: number } | undefined {
  const parts = file.split('/');
  const name = parts.pop() ?? '';
  const place = [folder, ...parts].join('/');
  for (const root of roots) {
    const info = statSync(join(root.path, ...place.split('/'), name), { throwIfNoEntry: false });
    if (info?.isFile() === true) {
      return { folder: place, bytes: info.size };
    }
  }
  return undefined;
}
