import { isForgotten, makeBackgroundHasher } from '../../system/index.ts';
import { parseLoraHeader } from '../domain/header.ts';

import type { HeaderRead } from '../domain/judge.ts';
import type { HashRecord, LoraFile, LoraFiles, LoraHashCache } from './ports.ts';

/** What the catalog remembers of one file while its size and modification time hold. */
export interface Known {
  readonly sizeBytes: number;
  readonly mtimeMs: number;
  readonly read: HeaderRead;
  sha256?: string;
  /** Set when hashing failed: not retried until the file changes. */
  failed?: boolean;
}

/** A file found by a scan, with what is known of it. */
export interface Indexed {
  readonly file: LoraFile;
  readonly entry: Known;
}

/** What `makeLoraIndex` needs. */
export interface LoraIndexDeps {
  files: LoraFiles;
  hashes: LoraHashCache;
  folders: () => readonly string[];
  /** Hears a file (or the hash cache) that could not be read or written. */
  onHashError?: ((error: unknown, path: string) => void) | undefined;
}

/** The scanned files and their hashes. */
export interface LoraIndex {
  /** The files now installed, one per name (the first folder wins), headers read once. */
  scan: () => Promise<Indexed[]>;
  /** Starts hashing in the background, one file at a time; a no-op when done, failed or running. */
  hashInBackground: (item: Indexed) => void;
  /** The file's sha256, waiting for a running hash; `undefined` when it cannot be hashed. */
  sha256Of: (item: Indexed) => Promise<string | undefined>;
  /** Resolves when no hash is running. */
  settled: () => Promise<void>;
  /** Ends the background hashing for good (a running hash is aborted, an aborted file is not failed); resolves once it has unwound. */
  stop: () => Promise<void>;
  /**
   * Takes a verified sha256 for the file at `path` (a download just checked it). No I/O: the next `scan` that
   * sees the file under that path keeps the hash instead of computing it, then saves it.
   */
  rememberHash: (path: string, sha256: string) => void;
  /** Forgets everything about the files at these paths (lower case, `/`) and saves the hash cache without them. */
  forget: (gone: ReadonlySet<string>) => Promise<void>;
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const keyOf = (file: LoraFile): string => file.path.toLowerCase();

/** Reads a file's header into a `HeaderRead`; a failure becomes its human message. */
const readHeader = (files: LoraFiles, path: string): Promise<HeaderRead> =>
  files.readHeader(path).then(
    (raw): HeaderRead => {
      const header = parseLoraHeader(raw);
      return header === undefined
        ? { error: 'Not a LoRA: the header lists no tensors' }
        : { header };
    },
    (error: unknown): HeaderRead => ({ error: errorMessage(error) }),
  );

/** The cached hashes, read from the port once and kept as the working copy. */
const hashLoader = (deps: LoraIndexDeps): (() => Promise<Record<string, HashRecord>>) => {
  let persisted: Promise<Record<string, HashRecord>> | undefined;
  return () => {
    persisted ??= deps.hashes
      .load()
      .then((records) => ({ ...records }))
      .catch((error: unknown) => {
        deps.onHashError?.(error, 'the hash cache');
        return {};
      });
    return persisted;
  };
};

/** Saves every known hash into the working copy and out through the port. */
const saveHashes = async (
  deps: LoraIndexDeps,
  loadHashes: () => Promise<Record<string, HashRecord>>,
  known: ReadonlyMap<string, Known>,
): Promise<void> => {
  const records = await loadHashes();
  for (const [key, entry] of known) {
    if (entry.sha256 !== undefined) {
      records[key] = { sizeBytes: entry.sizeBytes, mtimeMs: entry.mtimeMs, sha256: entry.sha256 };
    }
  }
  await deps.hashes.save(records).catch((error: unknown) => {
    deps.onHashError?.(error, 'the hash cache');
  });
};

/** Drops the saved hashes of files deleted for good from the working copy and saves it. */
const forgetSaved = async (
  deps: LoraIndexDeps,
  records: Record<string, HashRecord>,
  gone: ReadonlySet<string>,
): Promise<void> => {
  for (const key of Object.keys(records).filter((one) => isForgotten(gone, one))) {
    Reflect.deleteProperty(records, key);
  }
  await deps.hashes.save(records).catch((error: unknown) => {
    deps.onHashError?.(error, 'the hash cache');
  });
};

/** One file per name, the first folder's winning, as ComfyUI resolves a clash; compared ignoring letter case. */
const firstOfEachName = (files: readonly LoraFile[]): LoraFile[] => {
  const byName = new Map<string, LoraFile>();
  for (const file of [...files].sort((a, b) => a.folder - b.folder)) {
    byName.set(file.name.toLowerCase(), byName.get(file.name.toLowerCase()) ?? file);
  }
  return [...byName.values()];
};

/** The hash to start a freshly read file with: one handed in by `rememberHash`, else a saved one that still fits. */
const trustedHash = (
  file: LoraFile,
  saved: HashRecord | undefined,
  handed: string | undefined,
): string | undefined =>
  handed ??
  (saved?.sizeBytes === file.sizeBytes && saved.mtimeMs === file.mtimeMs
    ? saved.sha256
    : undefined);

/** Gives an already known file a verified hash, clearing an earlier failure to read it. */
const adopt = (entry: Known, sha256: string): void => {
  entry.sha256 = sha256;
  delete entry.failed;
};

/**
 * The catalog's memory of the folders: headers read once per size and modification time, hashes
 * loaded from the cache, computed in the background and saved again. Scanning is a few `stat`s
 * per call, so the index is always current and nothing watches a folder.
 */
export const makeLoraIndex = (deps: LoraIndexDeps): LoraIndex => {
  const known = new Map<string, Known>();
  const hasher = makeBackgroundHasher();
  /** Verified hashes handed in by `rememberHash`, by lower-cased path, until a scan meets the file. */
  const verified = new Map<string, string>();

  const loadHashes = hashLoader(deps);

  const remember = async (file: LoraFile): Promise<Known> => {
    const key = keyOf(file);
    const found = known.get(key);
    if (found?.sizeBytes === file.sizeBytes && found.mtimeMs === file.mtimeMs) {
      verified.delete(key);
      return found;
    }
    const read = await readHeader(deps.files, file.path);
    const handed = verified.get(key);
    const sha256 = trustedHash(file, (await loadHashes())[key], handed);
    const fresh: Known = {
      sizeBytes: file.sizeBytes,
      mtimeMs: file.mtimeMs,
      read,
      ...(sha256 === undefined ? {} : { sha256 }),
    };
    known.set(key, fresh);
    if (handed !== undefined) {
      verified.delete(key);
      await persist();
    }
    return fresh;
  };

  const persist = (): Promise<void> => saveHashes(deps, loadHashes, known);

  const hashInBackground = ({ file, entry }: Indexed): void => {
    if (entry.sha256 !== undefined || entry.failed === true) {
      return;
    }
    hasher.start(keyOf(file), {
      hash: (signal) => deps.files.hash(file.path, signal),
      done: async (sha256) => {
        entry.sha256 = sha256;
        await persist();
      },
      failed: (error) => {
        entry.failed = true;
        deps.onHashError?.(error, file.path);
      },
    });
  };

  return {
    scan: async () => {
      const indexed: Indexed[] = [];
      for (const file of firstOfEachName(await deps.files.scan(deps.folders()))) {
        indexed.push({ file, entry: await remember(file) });
      }
      return indexed;
    },
    hashInBackground,
    sha256Of: async (item) => {
      hashInBackground(item);
      await hasher.running(keyOf(item.file));
      return item.entry.sha256;
    },
    settled: () => hasher.settled(),
    stop: () => hasher.stop(),
    forget: async (gone) => {
      for (const table of [known, verified]) {
        for (const key of [...table.keys()].filter((one) => isForgotten(gone, one))) {
          table.delete(key);
        }
      }
      await forgetSaved(deps, await loadHashes(), gone);
    },
    rememberHash: (path, sha256) => {
      const key = path.toLowerCase();
      verified.set(key, sha256);
      const current = known.get(key);
      if (current !== undefined) {
        // Already scanned (unhashed, or an older copy): a scan that finds the same file keeps this entry, a
        // changed one is rebuilt from `verified`.
        adopt(current, sha256);
        void persist();
      }
    },
  };
};
