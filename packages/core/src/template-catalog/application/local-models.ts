import { LOCAL_PLACES, LOCAL_READ_REV, isUrlVariant, variantFileName } from '@onart/contracts';

import {
  folderOfPlace,
  GGUF_HEAD_BYTES,
  isShardName,
  kindOfName,
  localIdOf,
  readLocalGguf,
  readLocalHeader,
  readOfKind,
} from '../domain/local-file.ts';
import { judgeDraft, judgeInstalled, placeOfInstall } from './local-judgement.ts';
import { verifierOf } from './local-verified.ts';

import type { FileSignature, LocalRead, StoredLocalFile, TemplateEntry } from '@onart/contracts';
import type { FileContext, InstalledCheckpoint, LocalModel } from './local-judgement.ts';
import type { FoundLocalFile, LocalModelFiles, LocalModelStore } from './ports.ts';

/** The least time between two scans a catalog read starts (the scans after a download, a delete or a change of the roots are not held back). */
export const LOCAL_SCAN_INTERVAL_MS = 15_000;

/** A file a helper model claims: its folder under a root, its path under it (`/` between segments) and its pinned size. */
interface ClaimedFile {
  readonly folder: string;
  readonly file: string;
  readonly bytes: number;
}

/** What {@link makeLocalModels} reads and writes. */
export interface LocalModelsDeps {
  readonly files: LocalModelFiles;
  readonly store: LocalModelStore;
  /** The model roots in the engine's search order, read at each scan; `undefined` until the studio has them (nothing is scanned). */
  readonly roots: () => readonly { readonly path: string }[] | undefined;
  /** The entries the catalog serves: the families a file is matched to. */
  readonly entries: () => readonly TemplateEntry[];
  /** The generic checkpoint graph (`GENERIC_CHECKPOINT`). */
  readonly generic: TemplateEntry;
  /** `models.families`, read live. */
  readonly families: () => Readonly<Record<string, string>>;
  /** The signatures of the families whose template waits for the engine, read live: a file of one reads «Потрібне оновлення рушія». */
  readonly waiting?: () => readonly FileSignature[];
  /** Whether the engine's node list has the GGUF twins, read live: a home that gains the pack opens its GGUF files at the next read. */
  readonly gguf?: () => boolean;
  /**
   * The checkpoints installed from Hugging Face, read live and the same array until one is added or ended: each is judged from its record
   * like a file of his own (never hashed: its hash is the repo's, verified by its download), its place is no row of the scan, and it reads
   * «не перевірено» until its first frame.
   */
  readonly installs?: () => readonly InstalledCheckpoint[];
  /**
   * The files the helper models claim in the scanned folders (a diffusion model that is a helper's weights, SeedVR2's): each by its folder
   * under a root, its path under it and its pinned size. Such a file is no model of his own and no row of the scan. Read at each scan.
   */
  readonly claimed?: (() => readonly ClaimedFile[]) | undefined;
  /** Which of these model ids a finished frame was ever made with (the frames' own reading); without it every file reads as verified. */
  readonly drawn?: (ids: readonly string[]) => ReadonlySet<string>;
  /** Told when what a model of his own is changed (a file came, went, was counted, a family was read); the studio publishes `models.catalog-changed`. */
  readonly changed: () => void;
  /** Told why a read, a hash or a write failed; the state it had stays. */
  readonly onError: (error: unknown) => void;
  /** Epoch ms. */
  readonly now: () => number;
  /** Once aborted (the studio is stopping) nothing new is started. */
  readonly signal?: AbortSignal;
}

export type { InstalledCheckpoint, LocalModel } from './local-judgement.ts';

/** The model files of his own: scanned off every request's path, kept in a cache file, and judged against the families at each read. */
export interface LocalModels {
  /** Reads the cache file, so a model counted before has its adapter at once; never rejects. */
  load(): Promise<void>;
  /**
   * Looks through every root's `checkpoints`, `diffusion_models` and `unet` again, keeps the header of a file it has seen (same path, size
   * and mtime), writes the cache and starts counting the hash of a file that can run. A call during a scan makes one more after it.
   * Never rejects.
   */
  scan(): Promise<void>;
  /** Starts a scan unless one started within {@link LOCAL_SCAN_INTERVAL_MS}; never waits. */
  scanIfStale(): void;
  /** Every file as a model or a reason row, memoised: the same array until a file, the entries or a family choice changes. */
  models(): readonly LocalModel[];
  /**
   * The ids of the models that run (they have an `entry`) and have made no finished frame on this PC yet, so their card says
   * «не перевірено». Read from the frames at the first call after the models or a frame changed, never stored.
   */
  unverified(): ReadonlySet<string>;
  /** A frame finished with `model`: the mark of a model of his own that was unverified goes at the next read, and the studio is told. */
  noteFrame(model: string): void;
  /** Whether a model of his own runs on the entry `id`'s graph (the catalog keeps that entry's version while one does). */
  usesFamily(id: string): boolean;
}

const MODELS_NONE: readonly LocalModel[] = [];
const NO_INSTALLS: readonly InstalledCheckpoint[] = [];
const NO_SIGNATURES: readonly FileSignature[] = [];

/** `<folder>|<lower-case name>|<bytes>`: how a file is told from another, the name as Windows compares it. */
const placeKey = (folder: string, name: string, bytes: number): string =>
  `${folder}|${name.toLowerCase()}|${String(bytes)}`;

/** The `placeKey` of every file an entry's roles name, and of every installed checkpoint: such a file is that model's, never a row of its own. */
function knownFilesOf(
  entries: readonly TemplateEntry[],
  installs: readonly InstalledCheckpoint[],
  claimed: readonly ClaimedFile[],
): ReadonlySet<string> {
  const known = new Set<string>();
  for (const { folder, file, bytes } of claimed) {
    known.add(placeKey(folder, file.replaceAll('/', '\\'), bytes));
  }
  for (const { record } of installs) {
    const place = placeOfInstall(record);
    if (place !== undefined) {
      known.add(placeKey(record.folder, place.file, record.bytes));
    }
  }
  for (const { manifest } of entries) {
    for (const source of Object.values(manifest.sources ?? {})) {
      const [folder = '', ...inner] = source.folder.split('/');
      for (const variant of source.variants.filter(isUrlVariant)) {
        known.add(placeKey(folder, [...inner, variantFileName(variant)].join('\\'), variant.bytes));
      }
    }
  }
  return known;
}

const sameFile = (a: StoredLocalFile, b: Pick<FoundLocalFile, 'path' | 'bytes' | 'mtimeMs'>) =>
  a.path === b.path && a.bytes === b.bytes && a.mtimeMs === b.mtimeMs;

const byName = (a: StoredLocalFile, b: StoredLocalFile): number =>
  a.file.toLowerCase().localeCompare(b.file.toLowerCase()) || a.path.localeCompare(b.path);

const keyOf = (file: StoredLocalFile): string =>
  `${file.path}|${String(file.bytes)}|${String(file.mtimeMs)}`;

const idOfFile = (file: StoredLocalFile): string =>
  localIdOf({ folder: folderOfPlace(file.place), file: file.file, bytes: file.bytes });

/** What the scan reads and reports: the ports and the error sink. */
type ScanDeps = Pick<LocalModelsDeps, 'files' | 'entries' | 'installs' | 'claimed' | 'onError'>;

/** The header a file says of itself: kept for a file seen before, else read (never for a part of a larger file, whose name says what it is). */
async function readOf(
  deps: ScanDeps,
  found: FoundLocalFile,
  seen: readonly StoredLocalFile[],
): Promise<{ read: LocalRead; sha256?: string }> {
  const before = seen.find((one) => sameFile(one, found));
  const kept = before?.sha256 === undefined ? {} : { sha256: before.sha256 };
  // a read made by an older reader is made again (a few KB of the file); the hash counted for the same file stays
  if (before?.read.rev === LOCAL_READ_REV) {
    return { read: before.read, ...kept };
  }
  return { read: await readHeadOf(deps, found), ...kept };
}

/** Reads what a file's head says of it, by the format its name says; a head that cannot be read is reported and leaves the file unread. */
async function readHeadOf(deps: ScanDeps, found: FoundLocalFile): Promise<LocalRead> {
  const kind = kindOfName(found.file);
  if (kind === 'headerless') {
    return readOfKind('headerless');
  }
  if (isShardName(found.file)) {
    return { kind: 'unreadable', rev: LOCAL_READ_REV };
  }
  try {
    return kind === 'gguf'
      ? readLocalGguf(await deps.files.head(found.path, GGUF_HEAD_BYTES))
      : readLocalHeader(await deps.files.header(found.path));
  } catch (error) {
    deps.onError(error);
    return kind === 'gguf' ? readOfKind('gguf') : { kind: 'unreadable', rev: LOCAL_READ_REV };
  }
}

/** The files found, less those an entry already names by name and size, one per id, the engine's first place winning. */
async function rowsOf(
  deps: ScanDeps,
  found: readonly FoundLocalFile[],
  seen: readonly StoredLocalFile[],
): Promise<StoredLocalFile[]> {
  const known = knownFilesOf(
    deps.entries(),
    deps.installs?.() ?? NO_INSTALLS,
    deps.claimed?.() ?? [],
  );
  const rows = new Map<string, StoredLocalFile>();
  const places = new Map<string, Set<string>>();
  for (const one of found) {
    const folder = folderOfPlace(one.place);
    if (kindOfName(one.file) === undefined || known.has(placeKey(folder, one.file, one.bytes))) {
      continue;
    }
    const group = placeKey(folder, one.file, 0);
    // a name the engine lists from more than one place or with more than one size is ambiguous (it loads the first it finds)
    places.set(group, (places.get(group) ?? new Set()).add(`${one.place}|${String(one.bytes)}`));
    const id = localIdOf({ folder, file: one.file, bytes: one.bytes });
    if (!rows.has(id)) {
      rows.set(id, { ...one, ...(await readOf(deps, one, seen)) });
    }
  }
  return [...rows.values()]
    .map((row) =>
      (places.get(placeKey(folderOfPlace(row.place), row.file, 0))?.size ?? 0) > 1
        ? { ...row, twoFolders: true as const }
        : row,
    )
    .toSorted(byName);
}

/**
 * Looks through every root's folders and answers the rows: a root that cannot answer (a drive asleep or gone) keeps what the last scan
 * saw there, so nothing is dropped on a guess. `undefined` while the studio has no roots.
 */
async function scanRoots(
  deps: ScanDeps & Pick<LocalModelsDeps, 'roots'>,
  seen: readonly StoredLocalFile[],
): Promise<StoredLocalFile[] | undefined> {
  const roots = deps.roots();
  if (roots === undefined) {
    return undefined;
  }
  const found: FoundLocalFile[] = [];
  for (const root of roots) {
    for (const place of LOCAL_PLACES) {
      try {
        found.push(...(await deps.files.list(root.path, place)));
      } catch (error) {
        deps.onError(error);
        found.push(...seen.filter((one) => one.root === root.path && one.place === place));
      }
    }
  }
  return rowsOf(deps, found, seen);
}

/** A file as the catalog shows it: a model when its family gives a graph and its hash is known, else a row with the reason. */
function judgeFile(file: StoredLocalFile, context: FileContext): LocalModel {
  const folder = folderOfPlace(file.place);
  return judgeDraft(
    {
      id: idOfFile(file),
      folder,
      file: file.file,
      bytes: file.bytes,
      sha256: file.sha256,
      read: file.read,
    },
    context,
    file.twoFolders === true,
  );
}

/** The files the service holds, and a number that changes with them. */
interface Held {
  files: readonly StoredLocalFile[];
  version: number;
}

/** The judgement of every file and installed checkpoint, memoised on what it reads (the files, the installs, the entries, the family choices); it starts nothing. */
function memoOf(deps: LocalModelsDeps, held: Held): () => readonly LocalModel[] {
  let memo:
    | {
        key: string;
        entries: readonly TemplateEntry[];
        waiting: readonly FileSignature[];
        installs: readonly InstalledCheckpoint[];
        models: readonly LocalModel[];
      }
    | undefined;
  return () => {
    const entries = deps.entries();
    const waiting = deps.waiting?.() ?? NO_SIGNATURES;
    const installs = deps.installs?.() ?? NO_INSTALLS;
    const families = deps.families();
    const gguf = deps.gguf?.() === true;
    const key = `${String(held.version)}|${JSON.stringify(families)}|${String(gguf)}`;
    if (
      memo?.key !== key ||
      memo.entries !== entries ||
      memo.waiting !== waiting ||
      memo.installs !== installs
    ) {
      const { generic } = deps;
      const context = { entries, generic, waiting, gguf };
      const own = held.files.map((file) =>
        judgeFile(file, { ...context, chosen: families[idOfFile(file)] }),
      );
      const fetched = installs.flatMap((install) => {
        const model = judgeInstalled(install, { ...context, chosen: undefined });
        return model === undefined ? [] : [model];
      });
      memo = {
        key,
        entries,
        waiting,
        installs,
        models: own.length + fetched.length === 0 ? MODELS_NONE : [...own, ...fetched],
      };
    }
    return memo.models;
  };
}

/**
 * Counts the hash of the files that can run and have none, one at a time, each kept as it is known; a file that failed is not tried
 * again until its size or mtime moves. Returns the starter, which does nothing while a count runs.
 */
function hasherOf(
  deps: LocalModelsDeps,
  held: Held,
  current: () => readonly LocalModel[],
  keep: (next: readonly StoredLocalFile[]) => Promise<void>,
): () => void {
  let hashing: Promise<void> | undefined;
  const failed = new Set<string>();
  const stopped = (): boolean => deps.signal?.aborted === true;
  const pending = (): StoredLocalFile | undefined => {
    const waiting = new Set(
      current()
        .filter((model) => model.cause?.code === 'hashing')
        .map((model) => model.id),
    );
    return held.files.find((file) => waiting.has(idOfFile(file)) && !failed.has(keyOf(file)));
  };
  const countOne = async (file: StoredLocalFile): Promise<void> => {
    try {
      const sha256 = await deps.files.hash(file.path);
      const kept = held.files.find((one) => sameFile(one, file));
      if (kept !== undefined) {
        await keep(held.files.map((one) => (one === kept ? { ...one, sha256 } : one)));
      }
    } catch (error) {
      failed.add(keyOf(file));
      deps.onError(error);
    }
  };
  return () => {
    if (hashing !== undefined || stopped() || pending() === undefined) {
      return;
    }
    hashing = (async () => {
      for (let file = pending(); file !== undefined && !stopped(); file = pending()) {
        await countOne(file);
      }
    })().finally(() => {
      hashing = undefined;
    });
  };
}

/** `deps` with a report that ends once the studio began to stop: a read, hash or write ending then may find its log closed. */
const quietOnceStopped = (given: LocalModelsDeps): LocalModelsDeps => ({
  ...given,
  onError: (error) => {
    if (given.signal?.aborted !== true) {
      given.onError(error);
    }
  },
});

/** The scanned rows with every hash counted while the scan was listing, or that file would be read whole again. */
const withCounted = (
  scanned: readonly StoredLocalFile[],
  held: readonly StoredLocalFile[],
): StoredLocalFile[] =>
  scanned.map((row) => {
    const counted =
      row.sha256 === undefined
        ? held.find((one) => one.sha256 !== undefined && sameFile(one, row))
        : undefined;
    return counted?.sha256 === undefined ? row : { ...row, sha256: counted.sha256 };
  });

/**
 * The model files of the user's own. Read-only: the scan lists and opens the first bytes of a file, and counts its hash
 * once, in the background; nothing is written into a root, nothing is loaded into memory. The cache file is the only thing it writes.
 */
export function makeLocalModels(given: LocalModelsDeps): LocalModels {
  const deps = quietOnceStopped(given);
  const held: Held = { files: [], version: 0 };
  const current = memoOf(deps, held);
  let scanning: Promise<void> | undefined;
  let again = false;
  const takeAgain = (): boolean => {
    const asked = again;
    again = false;
    return asked;
  };
  let lastScan = Number.NEGATIVE_INFINITY;
  const stopped = (): boolean => deps.signal?.aborted === true;

  /** Takes a new list, writes the cache and tells the studio; a cache that cannot be written is reported and the list stands. */
  const keep = async (next: readonly StoredLocalFile[]): Promise<void> => {
    if (stopped()) {
      return; // the studio is stopping: its data folder may be gone; the next start scans again (a hash ended now is counted again)
    }
    held.files = next;
    held.version += 1;
    try {
      await deps.store.write(next);
    } catch (error) {
      deps.onError(error);
    }
    deps.changed();
  };
  const startHashing = hasherOf(deps, held, current, keep);
  const verifier = verifierOf(deps, current);

  const scanOnce = async (): Promise<void> => {
    const scanned = await scanRoots(deps, held.files);
    const next = scanned === undefined ? undefined : withCounted(scanned, held.files);
    if (next !== undefined && !stopped() && JSON.stringify(next) !== JSON.stringify(held.files)) {
      await keep(next);
    }
  };
  const scan = (): Promise<void> => {
    if (scanning !== undefined) {
      again = true;
      return scanning;
    }
    lastScan = deps.now();
    scanning = (async () => {
      do {
        await scanOnce().catch(deps.onError);
      } while (takeAgain() && !stopped());
    })().finally(() => {
      scanning = undefined;
      startHashing();
    });
    return scanning;
  };

  return {
    async load() {
      try {
        const kept = await deps.store.read();
        if (held.files.length === 0 && kept.length > 0) {
          held.files = kept;
          held.version += 1;
        }
      } catch (error) {
        deps.onError(error);
      }
    },
    scan,
    scanIfStale() {
      if (deps.now() - lastScan >= LOCAL_SCAN_INTERVAL_MS) {
        void scan();
      }
    },
    models: () => {
      const all = current();
      startHashing();
      return all;
    },
    unverified: verifier.unverified,
    noteFrame: verifier.noteFrame,
    usesFamily: (id) => current().some((model) => model.entry !== undefined && model.family === id),
  };
}
