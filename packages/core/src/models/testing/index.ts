// The models module's fake: an in-memory model-file catalog.

import { makeSpecFiles } from '../../system/testing/index.ts';

import { AppError } from '@onart/contracts';

import type {
  HeldFile,
  HeldPlace,
  HoldingFolder,
  HoldRecord,
  Recycler,
} from '../application/deletion-ports.ts';
import type { HoldId } from '@onart/contracts';
import type { ModelFiles, PartFiles, SplitSetFiles } from '../application/ports.ts';
import type { GgufFile } from '../domain/leftovers.ts';

/** An in-memory `ModelFiles` with a counter of the hashes it computed. */
interface MemoryModelFiles extends ModelFiles {
  /** Puts or replaces a file (a replaced file hashes fine again) at `<root>\<folder>\<name>`; `sha256` is what `hash` answers. */
  put(path: string, file: { sizeBytes: number; mtimeMs?: number; sha256: string }): void;
  /** Makes `hash` of `path` fail from now on. */
  failHash(path: string): void;
  /** Paths that were hashed, in order. */
  readonly hashed: string[];
  /** Every path `locate` was asked about, in order. */
  readonly located: string[];
}

/** Builds an empty `MemoryModelFiles`. */
export const makeMemoryModelFiles = (): MemoryModelFiles => {
  const files = makeSpecFiles<{ sizeBytes: number; mtimeMs: number; sha256: string }>(
    (file) => file.sha256,
  );
  const located: string[] = [];
  return {
    hashed: files.hashed,
    located,
    failHash: files.failHash,
    put: (path, file) => {
      files.put(path, { mtimeMs: 1_000, ...file });
    },
    locate: (root, folder, name) => {
      const path = `${root}\\${folder.replaceAll('/', '\\')}\\${name}`;
      located.push(path);
      const found = files.find(path);
      return Promise.resolve(
        found && {
          folder,
          path: found.path,
          sizeBytes: found.spec.sizeBytes,
          mtimeMs: found.spec.mtimeMs,
        },
      );
    },
    hash: files.hash,
  };
};

/** An in-memory {@link PartFiles}: the `.part` files of a model root, by the path they were put at. */
export interface MemoryPartFiles extends PartFiles {
  /** Puts the `.part` of the file at `<root>/<path>` (`path` is `folder/name`, without `.part`). */
  put(root: string, path: string, sizeBytes: number): void;
  /** The paths (`root|folder/name`) `remove` deleted, in order. */
  readonly removed: string[];
}

/** Builds an empty {@link MemoryPartFiles}. */
export const makeMemoryPartFiles = (): MemoryPartFiles => {
  const held = new Map<string, number>();
  const removed: string[] = [];
  const keyOf = (root: string, path: string): string => `${root}|${path}`;
  return {
    removed,
    put: (root, path, sizeBytes) => {
      held.set(keyOf(root, path), sizeBytes);
    },
    size: (root, folder, name) => Promise.resolve(held.get(keyOf(root, `${folder}/${name}`))),
    scan: (root, folder) =>
      Promise.resolve(
        [...held]
          .filter(([key]) => key.startsWith(keyOf(root, `${folder}/`)))
          .map(([key, sizeBytes]) => ({
            path: key.slice(keyOf(root, `${folder}/`).length),
            sizeBytes,
          })),
      ),
    remove: (root, folder, name) => {
      const key = keyOf(root, `${folder}/${name}`);
      removed.push(key);
      return Promise.resolve(held.delete(key));
    },
  };
};

/** An in-memory {@link SplitSetFiles}: the `.gguf` files of a model root, by the path they were put at. */
export interface MemorySplitSetFiles extends SplitSetFiles {
  /** Puts a finished file `<folder>/<name>` in `root`; `repo` is what its origin names (none for a file of his own). */
  put(root: string, path: string, bytes: number, repo?: string): void;
  /** The paths (`root|folder/name`) `remove` deleted, in order. */
  readonly removed: string[];
}

/** Builds an empty {@link MemorySplitSetFiles}. */
export const makeMemorySplitSetFiles = (): MemorySplitSetFiles => {
  const held = new Map<string, GgufFile & { root: string }>();
  const removed: string[] = [];
  const keyOf = (root: string, folder: string, name: string): string => `${root}|${folder}/${name}`;
  return {
    removed,
    put: (root, path, bytes, repo) => {
      const at = path.lastIndexOf('/');
      const [folder, name] = [path.slice(0, at), path.slice(at + 1)];
      held.set(keyOf(root, folder, name), { root, folder, name, bytes, repo });
    },
    list: (root) => Promise.resolve([...held.values()].filter((file) => file.root === root)),
    remove: (root, folder, name) => {
      removed.push(keyOf(root, folder, name));
      return Promise.resolve(held.delete(keyOf(root, folder, name)));
    },
  };
};

/** An in-memory {@link HoldingFolder}: a table of holds, with the paths that are `taken` again and a way to fail a move. */
export interface MemoryHolding extends HoldingFolder {
  /** The holds now there, by id. */
  readonly holds: Map<string, HoldRecord>;
  /** Paths (`root/path`) that are occupied again: an undo of a hold with one of them is refused. */
  readonly taken: Set<string>;
  /** The `keep` folders each `hold` was asked to leave in place, in call order. */
  readonly kept: (readonly string[])[];
  /** Makes the next `hold` fail as if a file were open elsewhere. */
  failNextHold(): void;
  /** The files an ended hold deleted for good (one of his only when he confirmed it and the window's end named it), in order. */
  readonly deleted: HeldFile[];
  /** The files of his that an ended hold moved home, in order. */
  readonly home: HeldFile[];
  /** What the hold was asked, in order: `hold`, `release`, `purge`. */
  readonly events: string[];
}

/** An in-memory {@link Recycler}: its bin holds up to `limit` bytes (none when `off`), and it records each file it was asked to recycle. */
export interface FakeRecycler extends Recycler {
  /** The paths recycled, in order. */
  readonly recycled: string[];
  /** The drive's bin capacity in bytes; a file above it is `too-big`. */
  limit: number;
  /** The bin is switched off for the drive. */
  off: boolean;
  /** Makes the next `recycle` fail as if the file were open elsewhere. */
  failNextRecycle(): void;
}

/** Builds a {@link FakeRecycler} that holds any size; `events` (the holding's) gets a `recycle` line for each file it recycles. */
export const makeFakeRecycler = (events: string[] = []): FakeRecycler => {
  let failing = false;
  const recycler: FakeRecycler = {
    recycled: [],
    limit: Number.POSITIVE_INFINITY,
    off: false,
    failNextRecycle: () => {
      failing = true;
    },
    check: (_path, bytes) =>
      Promise.resolve(recycler.off ? 'off' : bytes > recycler.limit ? 'too-big' : 'ok'),
    recycle: (path) => {
      if (failing) {
        failing = false;
        return Promise.reject(new AppError('CONFLICT', 'open', { details: { reason: 'in-use' } }));
      }
      events.push('recycle');
      recycler.recycled.push(path);
      return Promise.resolve();
    },
  };
  return recycler;
};

/** Whether the window's end deletes this file of his for good: he confirmed it and `deleting` names it. */
const goes = (file: HeldFile, deleting: readonly HeldPlace[] = []): boolean =>
  file.his === true &&
  file.forGood === true &&
  deleting.some((one) => one.root === file.root && one.path === file.path);

/** Builds an empty {@link MemoryHolding}. */
export const makeMemoryHolding = (): MemoryHolding => {
  const holds = new Map<string, HoldRecord>();
  const taken = new Set<string>();
  const kept: (readonly string[])[] = [];
  const deleted: HeldFile[] = [];
  const home: HeldFile[] = [];
  const events: string[] = [];
  let failing = false;
  let count = 0;
  /** Ends a hold as the real one does: his files go home (a confirmed one `deleting` names goes with the others), the others are deleted. */
  const end = (id: string, deleting?: readonly HeldPlace[]): HoldRecord | undefined => {
    const record = holds.get(id);
    holds.delete(id);
    if (record === undefined) {
      return undefined;
    }
    home.push(...record.files.filter((file) => file.his === true && !goes(file, deleting)));
    const ours = record.files.filter((file) => file.his !== true || goes(file, deleting));
    deleted.push(...ours);
    return ours.length === 0 ? undefined : { ...record, files: ours };
  };
  return {
    holds,
    taken,
    kept,
    deleted,
    home,
    events,
    failNextHold: () => {
      failing = true;
    },
    hold: (files, keep = []) => {
      events.push('hold');
      kept.push(keep);
      if (failing) {
        failing = false;
        return Promise.reject(new AppError('CONFLICT', 'open', { details: { reason: 'in-use' } }));
      }
      count += 1;
      const record: HoldRecord = {
        id: `hold_${String(count).padStart(16, '0')}`,
        at: count,
        files: [...files],
      };
      holds.set(record.id, record);
      return Promise.resolve(record);
    },
    undo: (id) => {
      const record = holds.get(id);
      if (record === undefined) {
        return Promise.reject(new AppError('NOT_FOUND', 'The undo window has passed'));
      }
      const clash = record.files.find((file: HeldFile) => taken.has(`${file.root}/${file.path}`));
      if (clash !== undefined) {
        return Promise.reject(
          new AppError('CONFLICT', 'occupied', { details: { reason: 'occupied' } }),
        );
      }
      holds.delete(id);
      return Promise.resolve([...record.files]);
    },
    purge: (id, deleting) => {
      events.push('purge');
      return Promise.resolve(end(id, deleting));
    },
    release: (id, deleting) => {
      events.push('release');
      const record = holds.get(id);
      const his = record?.files.filter((file) => file.his === true && !goes(file, deleting)) ?? [];
      if (record !== undefined && his.length > 0) {
        holds.set(id, { ...record, files: record.files.filter((file) => !his.includes(file)) });
        home.push(...his);
      }
      return Promise.resolve(his);
    },
    heldIds: () => [...holds.keys()] as HoldId[],
    purgeHolds: (ids) => Promise.resolve(ids.flatMap((id) => end(id) ?? [])),
  };
};
