import { isForgotten, makeBackgroundHasher } from '../../system/index.ts';
import { readGgufHeader } from '../domain/gguf.ts';

import type { LlmFileEntry, LlmFiles, LlmHashCache, LlmHashRecord } from './ports.ts';
import type { GgufHeader } from '@onart/contracts';

/** Bytes read first for a header; most models' pairs end well inside it. */
const HEAD_FIRST = 64 * 1024;
/** Bytes read when the first read was cut short. */
const HEAD_MORE = 256 * 1024;

/** What {@link makeFileMemory} needs. */
export interface FileMemoryDeps {
  readonly files: LlmFiles;
  readonly hashes: LlmHashCache;
  /** Hears that a background hash finished, so an origin may now match. */
  readonly onChange?: (() => void) | undefined;
  /** Hears a file that could not be read or hashed (it is retried only after it changes). */
  readonly onError?: ((error: unknown, path: string) => void) | undefined;
}

/** What the catalog remembers between scans: headers per size and modification time, and hashes. */
export interface FileMemory {
  /** The file's header, read once per size and modification time; unreadable counts as broken. */
  header(file: LlmFileEntry): Promise<GgufHeader>;
  /** The loaded hash cache is merged in (once); call before {@link FileMemory.sha256}. */
  load(): Promise<void>;
  /** The file's hash if one is known and still fits its size and time; otherwise starts hashing it in the background. */
  sha256(file: LlmFileEntry): string | undefined;
  /** Takes the verified sha256 of a file just downloaded (no I/O until the next scan). */
  remember(path: string, sha256: string): void;
  /** Forgets the headers and hashes of files deleted for good (paths lower case with `/`) and saves the hash cache without them. */
  forget(gone: ReadonlySet<string>): Promise<void>;
  /** Resolves when no hash is running. */
  settled(): Promise<void>;
  /**
   * Ends the background hashing for good: a running hash is aborted, the queued ones never start, a scan after this starts
   * none, and nothing is reported (`onChange`, `onError`) afterwards. Resolves once the aborted work has unwound.
   */
  stop(): Promise<void>;
}

const keyOf = (file: LlmFileEntry): string => file.path.toLowerCase();
const versionOf = (file: LlmFileEntry): string => `${String(file.bytes)}:${String(file.mtimeMs)}`;

/** Merges the saved hash cache into `hashed`; a cache that cannot be read is reported and left out. */
const loadCache = (deps: FileMemoryDeps, hashed: Map<string, LlmHashRecord>): Promise<void> =>
  deps.hashes
    .load()
    .then((records) => {
      for (const [key, record] of Object.entries(records)) {
        hashed.set(key, record);
      }
    })
    .catch((error: unknown) => {
      deps.onError?.(error, 'the hash cache');
    });

/** The hashes: loaded from the saved cache, handed in by downloads, computed in the background one file at a time. */
const makeHashes = (
  deps: FileMemoryDeps,
): Omit<FileMemory, 'header' | 'forget'> & {
  dropHashes(gone: ReadonlySet<string>): Promise<void>;
} => {
  const hashed = new Map<string, LlmHashRecord>();
  const handed = new Map<string, string>();
  /** Files that could not be hashed, by path, with the version they failed at. */
  const failed = new Map<string, string>();
  const hasher = makeBackgroundHasher();
  let loaded: Promise<void> | undefined;

  const persist = (): Promise<void> =>
    deps.hashes.save(Object.fromEntries(hashed)).catch((error: unknown) => {
      deps.onError?.(error, 'the hash cache');
    });

  const hashInBackground = (file: LlmFileEntry): void => {
    const key = keyOf(file);
    if (failed.get(key) === versionOf(file)) {
      return;
    }
    hasher.start(key, {
      hash: (signal) => deps.files.hash(file.path, signal),
      done: async (sha256) => {
        hashed.set(key, { sizeBytes: file.bytes, mtimeMs: file.mtimeMs, sha256 });
        await persist();
        deps.onChange?.();
      },
      failed: (error) => {
        failed.set(key, versionOf(file));
        deps.onError?.(error, file.path);
      },
    });
  };

  return {
    load: () => {
      loaded ??= loadCache(deps, hashed);
      return loaded;
    },
    sha256: (file) => {
      const key = keyOf(file);
      const given = handed.get(key);
      if (given !== undefined) {
        hashed.set(key, { sizeBytes: file.bytes, mtimeMs: file.mtimeMs, sha256: given });
        handed.delete(key);
        void persist();
        return given;
      }
      const saved = hashed.get(key);
      if (saved?.sizeBytes === file.bytes && saved.mtimeMs === file.mtimeMs) {
        return saved.sha256;
      }
      hashInBackground(file);
      return undefined;
    },
    remember: (path, sha256) => {
      handed.set(path.toLowerCase(), sha256);
    },
    dropHashes: async (gone) => {
      for (const table of [hashed, handed, failed]) {
        for (const key of [...table.keys()]) {
          if (isForgotten(gone, key)) {
            table.delete(key);
          }
        }
      }
      await persist();
    },
    settled: () => hasher.settled(),
    stop: () => hasher.stop(),
  };
};

/** The headers: read once per size and modification time (64 KiB, then 256 KiB when that was not enough). */
const makeHeaders = (
  deps: FileMemoryDeps,
): Pick<FileMemory, 'header'> & { drop(gone: ReadonlySet<string>): void } => {
  const headers = new Map<string, { version: string; header: GgufHeader }>();
  const readHead = async (file: LlmFileEntry): Promise<GgufHeader> => {
    const first = readGgufHeader(await deps.files.headBytes(file.path, HEAD_FIRST));
    return 'complete' in first && !first.complete
      ? readGgufHeader(await deps.files.headBytes(file.path, HEAD_MORE))
      : first;
  };
  return {
    header: async (file) => {
      const key = keyOf(file);
      const known = headers.get(key);
      if (known?.version === versionOf(file)) {
        return known.header;
      }
      try {
        const header = await readHead(file);
        headers.set(key, { version: versionOf(file), header });
        return header;
      } catch (error) {
        deps.onError?.(error, file.path);
        return { broken: true };
      }
    },
    drop: (gone) => {
      for (const key of [...headers.keys()]) {
        if (isForgotten(gone, key)) {
          headers.delete(key);
        }
      }
    },
  };
};

/**
 * The catalog's memory of the files: headers read once per size and modification time, hashes from the
 * saved cache, from a download that handed one in, or from a background hash that is saved again.
 */
export const makeFileMemory = (deps: FileMemoryDeps): FileMemory => {
  const headers = makeHeaders(deps);
  const hashes = makeHashes(deps);
  return {
    ...headers,
    ...hashes,
    forget: async (gone) => {
      headers.drop(gone);
      await hashes.load();
      await hashes.dropHashes(gone);
    },
  };
};
