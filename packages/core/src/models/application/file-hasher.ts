import { isForgotten } from '../../system/index.ts';

import type { HashRecord } from '../../loras/index.ts';
import type { FoundModelFile, ModelFiles, ModelHashCache } from './ports.ts';

/** True when `seen` was recorded for a file with this size and mtime. */
const sameFile = (
  seen: { sizeBytes: number; mtimeMs: number } | undefined,
  found: FoundModelFile,
): boolean => seen?.sizeBytes === found.sizeBytes && seen.mtimeMs === found.mtimeMs;

/** Hashes found files once: a cache by path, size and mtime that outlives the process. */
export interface FileHasher {
  /** Loads the saved records on first use; the sha256 of `found`, or `undefined` when it cannot be read. */
  sha256Of(found: FoundModelFile): Promise<string | undefined>;
  /** Saves the records when a hash was added since the last flush; a failed save is reported and retried by the next flush. */
  flush(): Promise<void>;
  /** Forgets the records of files deleted for good (paths lower case with `/`) and saves the rest. */
  forget(gone: ReadonlySet<string>): Promise<void>;
}

/**
 * Builds the hasher. A record is valid while the file keeps its size and mtime; a file that
 * failed to read is not retried until one of them changes. Callers serialize their calls.
 */
export const makeFileHasher = (deps: {
  files: ModelFiles;
  hashes: ModelHashCache;
  onError?: ((path: string, error: unknown) => void) | undefined;
}): FileHasher => {
  let records: Record<string, HashRecord> | undefined;
  let dirty = false;
  const failed = new Map<string, { sizeBytes: number; mtimeMs: number }>();

  const flush = async (): Promise<void> => {
    if (dirty && records !== undefined) {
      try {
        await deps.hashes.save(records);
        dirty = false;
      } catch (error) {
        deps.onError?.('the hash cache', error);
      }
    }
  };

  return {
    sha256Of: async (found) => {
      records ??= { ...(await deps.hashes.load()) };
      const key = found.path.toLowerCase();
      if (sameFile(records[key], found)) {
        return records[key]?.sha256;
      }
      if (sameFile(failed.get(key), found)) {
        return undefined;
      }
      const { sizeBytes, mtimeMs } = found;
      try {
        const sha256 = await deps.files.hash(found.path);
        failed.delete(key);
        records[key] = { sizeBytes, mtimeMs, sha256 };
        dirty = true;
        return sha256;
      } catch (error) {
        failed.set(key, { sizeBytes, mtimeMs });
        deps.onError?.(found.path, error);
        return undefined;
      }
    },
    forget: async (gone) => {
      records ??= { ...(await deps.hashes.load()) };
      for (const key of Object.keys(records)) {
        if (isForgotten(gone, key)) {
          Reflect.deleteProperty(records, key);
        }
      }
      for (const key of [...failed.keys()]) {
        if (isForgotten(gone, key)) {
          failed.delete(key);
        }
      }
      dirty = true;
      await flush();
    },
    flush,
  };
};
