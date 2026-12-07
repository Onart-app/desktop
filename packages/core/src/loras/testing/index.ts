// The loras module's fakes: in-memory LoRA files, hashes, triggers and origins, and a recording folder opener.

import { makeSpecFiles, sha256OfText } from '../../system/testing/index.ts';

import type {
  FolderOpener,
  HashRecord,
  LoraFile,
  LoraFiles,
  LoraCard,
  LoraHashCache,
  LoraOrigin,
  LoraOriginStore,
  LoraTriggerStore,
} from '../application/ports.ts';

export {
  FAKE_LORAS,
  emptyHeader,
  flux2LikeHeader,
  indexRange,
  kohyaQwenLikeHeader,
  krea2LikeHeader,
  loraPair,
  qwenLikeHeader,
  safetensorsHeader,
} from './lora-headers.ts';

/** What a memory file holds: its header (or a read error), its content (hashed) and times. */
interface MemoryLoraFileSpec {
  /** The parsed header JSON, or a string that makes `readHeader` fail with that message. */
  header: unknown;
  /** Hashed with sha256 as the file's content. */
  content?: string;
  sizeBytes?: number;
  mtimeMs?: number;
}

/** An in-memory `LoraFiles` with counters of how much work the catalog did. */
interface MemoryLoraFiles extends LoraFiles {
  /** Puts or replaces a file at an absolute Windows path. */
  put(path: string, spec: MemoryLoraFileSpec): void;
  remove(path: string): void;
  /** Paths whose header was read, in order. */
  readonly headerReads: string[];
  /** Paths that were hashed, in order. */
  readonly hashed: string[];
  /** Makes the next `hash` of `path` fail. */
  failHash(path: string): void;
}

/** Builds an empty `MemoryLoraFiles`. */
export const makeMemoryLoraFiles = (): MemoryLoraFiles => {
  const files = makeSpecFiles<MemoryLoraFileSpec>((spec) => sha256OfText(spec.content ?? ''));
  const headerReads: string[] = [];
  return {
    headerReads,
    hashed: files.hashed,
    put: files.put,
    remove: files.remove,
    failHash: files.failHash,
    hash: files.hash,
    scan: (folders) => {
      const found: LoraFile[] = [];
      folders.forEach((folder, index) => {
        const base = `${folder.toLowerCase()}\\`;
        for (const { path, spec } of files.all()) {
          if (path.toLowerCase().startsWith(base) && path.toLowerCase().endsWith('.safetensors')) {
            found.push({
              name: path.slice(base.length),
              path,
              sizeBytes: spec.sizeBytes ?? (spec.content ?? '').length,
              mtimeMs: spec.mtimeMs ?? 1_000,
              folder: index,
            });
          }
        }
      });
      return Promise.resolve(found);
    },
    readHeader: (path) => {
      headerReads.push(path);
      const found = files.find(path);
      if (found === undefined) {
        return Promise.reject(new Error('missing'));
      }
      return typeof found.spec.header === 'string'
        ? Promise.reject(new Error(found.spec.header))
        : Promise.resolve(found.spec.header);
    },
  };
};

/** An in-memory `LoraHashCache`; `records` is what it keeps. */
export const makeMemoryLoraHashCache = (
  initial: Record<string, HashRecord> = {},
): LoraHashCache & { records: Record<string, HashRecord> } => {
  const cache = { records: { ...initial } };
  return {
    get records() {
      return cache.records;
    },
    load: () => Promise.resolve({ ...cache.records }),
    save: (records) => {
      cache.records = { ...records };
      return Promise.resolve();
    },
  };
};

/** An in-memory `LoraTriggerStore`. */
export const makeMemoryLoraTriggers = (): LoraTriggerStore => {
  const rows = new Map<string, readonly string[]>();
  return {
    all: () => new Map(rows),
    set: (name, words) => {
      rows.set(name, [...words]);
    },
    clear: (name) => {
      rows.delete(name);
    },
  };
};

/** An in-memory `LoraOriginStore`. */
export const makeMemoryLoraOrigins = (initial: readonly LoraOrigin[] = []): LoraOriginStore => {
  const rows = new Map<string, LoraOrigin>();
  const cards = new Map<string, LoraCard>();
  const put = ({ card, ...origin }: LoraOrigin): void => {
    rows.set(origin.sha256, origin);
    if (card !== undefined && card.readme !== '') {
      cards.set(origin.sha256, card);
    } else {
      cards.delete(origin.sha256);
    }
  };
  initial.forEach(put);
  return {
    get: (sha256) => rows.get(sha256),
    all: () => [...rows.values()],
    put,
    card: (sha256) => cards.get(sha256),
    remove: (sha256) => {
      rows.delete(sha256);
      cards.delete(sha256);
    },
  };
};

/** A `FolderOpener` that opens nothing and remembers what it was asked to open. */
export const makeRecordingFolderOpener = (): FolderOpener & { readonly opened: string[] } => {
  const opened: string[] = [];
  return {
    opened,
    open: (path) => {
      opened.push(path);
      return Promise.resolve();
    },
  };
};
