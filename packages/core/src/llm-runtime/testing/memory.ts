import { makeSpecFiles, sha256OfText } from '../../system/testing/index.ts';

import type {
  LlmFileEntry,
  LlmFiles,
  LlmHashCache,
  LlmHashRecord,
  LlmLoadCache,
  LlmLoadRecord,
  LlmOrigin,
  LlmOriginStore,
  LlmRecord,
  LlmRecordStore,
  LlmRoot,
} from '../application/ports.ts';

/** What a memory file holds. */
interface MemoryLlmFileSpec {
  /** The bytes `headBytes` serves (a GGUF header from `modelHeader`), or a string for text that is not a model. */
  readonly head: Uint8Array | string;
  /** Hashed as the file's content; the head's text by default. */
  readonly content?: string;
  readonly bytes?: number;
  readonly mtimeMs?: number;
}

/** An in-memory `LlmFiles`, with counters of the work the catalog did. */
export interface MemoryLlmFiles extends LlmFiles {
  /** Puts or replaces a file at an absolute Windows path (`<root>\llm\<id>`). */
  put(path: string, spec: MemoryLlmFileSpec): void;
  remove(path: string): void;
  /** Paths whose head was read, in order. */
  readonly headReads: string[];
  /** Paths that were hashed, in order. */
  readonly hashed: string[];
  /** Makes the next `hash` of `path` fail. */
  failHash(path: string): void;
}

/** Builds an empty `MemoryLlmFiles`. */
export const makeMemoryLlmFiles = (): MemoryLlmFiles => {
  const headOf = (spec: MemoryLlmFileSpec): Uint8Array =>
    typeof spec.head === 'string' ? new TextEncoder().encode(spec.head) : spec.head;
  const files = makeSpecFiles<MemoryLlmFileSpec>((spec) =>
    sha256OfText(spec.content ?? new TextDecoder().decode(headOf(spec))),
  );
  const headReads: string[] = [];
  const entryOf = (
    root: LlmRoot,
    base: string,
    path: string,
    spec: MemoryLlmFileSpec,
  ): LlmFileEntry => ({
    path,
    id: path.slice(base.length).replaceAll('\\', '/'),
    bytes: spec.bytes ?? headOf(spec).byteLength,
    mtimeMs: spec.mtimeMs ?? 1000,
    root,
  });
  const scanRoot = (root: LlmRoot): LlmFileEntry[] => {
    const base = `${root.path.replace(/[\\/]+$/, '')}\\llm\\`;
    return [...files.all()]
      .filter(
        ({ path }) =>
          path.toLowerCase().startsWith(base.toLowerCase()) && path.toLowerCase().endsWith('.gguf'),
      )
      .map(({ path, spec }) => entryOf(root, base, path, spec));
  };
  return {
    headReads,
    hashed: files.hashed,
    put: files.put,
    remove: files.remove,
    failHash: files.failHash,
    hash: files.hash,
    scan: (roots: readonly LlmRoot[]) => Promise.resolve(roots.flatMap(scanRoot)),
    headBytes: (path, n) => {
      const found = files.find(path);
      if (found === undefined) {
        return Promise.reject(new Error(`no such file: ${path}`));
      }
      headReads.push(path);
      return Promise.resolve(headOf(found.spec).subarray(0, n));
    },
  };
};

/** An in-memory `LlmHashCache` that counts its saves. */
export interface MemoryLlmHashCache extends LlmHashCache {
  readonly records: Record<string, LlmHashRecord>;
  readonly saves: { count: number };
}

/** Builds a `MemoryLlmHashCache`, optionally holding `records`. */
export const makeMemoryLlmHashCache = (
  records: Record<string, LlmHashRecord> = {},
): MemoryLlmHashCache => {
  const saves = { count: 0 };
  return {
    records,
    saves,
    load: () => Promise.resolve({ ...records }),
    save: (next) => {
      saves.count += 1;
      for (const key of Object.keys(records)) {
        Reflect.deleteProperty(records, key);
      }
      Object.assign(records, next);
      return Promise.resolve();
    },
  };
};

/** An in-memory `LlmLoadCache`: the table is read and replaced as a whole, like the file. */
export interface MemoryLlmLoads extends LlmLoadCache {
  /** The table now stored. */
  readonly table: Record<string, LlmLoadRecord>;
}

/** Builds an empty `MemoryLlmLoads`. */
export const makeMemoryLlmLoads = (): MemoryLlmLoads => {
  const table: Record<string, LlmLoadRecord> = {};
  return {
    table,
    load: () => Promise.resolve({ ...table }),
    save: (next) => {
      for (const key of Object.keys(table)) {
        Reflect.deleteProperty(table, key);
      }
      Object.assign(table, next);
      return Promise.resolve();
    },
  };
};

/** An in-memory `LlmOriginStore`. */
export const makeMemoryLlmOrigins = (seed: readonly LlmOrigin[] = []): LlmOriginStore => {
  const origins = new Map(seed.map((origin) => [origin.sha256, origin]));
  return {
    byHash: (sha256) => origins.get(sha256),
    put: (origin) => {
      origins.set(origin.sha256, origin);
    },
    all: () => [...origins.values()],
    remove: (sha256) => {
      origins.delete(sha256);
    },
  };
};

/** An in-memory `LlmRecordStore`. */
export interface MemoryLlmRecords extends LlmRecordStore {
  /** The record now stored. */
  current: LlmRecord | undefined;
  /** Every record written, in order. */
  readonly written: LlmRecord[];
}

/** Builds an empty `MemoryLlmRecords`. */
export const makeMemoryLlmRecords = (): MemoryLlmRecords => {
  const store: MemoryLlmRecords = {
    current: undefined,
    written: [],
    read: () => Promise.resolve(store.current),
    write: (record) => {
      store.current = record;
      store.written.push(record);
      return Promise.resolve();
    },
    clear: () => {
      store.current = undefined;
      return Promise.resolve();
    },
  };
  return store;
};
