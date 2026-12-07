import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { mkdir, readFile, rm, rmdir } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { AppError, HoldIdSchema } from '@onart/contracts';
import { conflictRefusal } from '@onart/core';
import { z } from 'zod';

import { writeAtomic } from '../files/atomic-file.ts';
import { exists } from '../files/frame-files.ts';
import { renameRetrying } from '../files/rename-retrying.ts';

import type { HoldId } from '@onart/contracts';
import type { HeldFile, HeldPlace, HoldingFolder, HoldRecord } from '@onart/core';

/** The folder under a model root that holds deleted files for their undo window. */
export const HOLD_FOLDER = '.onart-deleted';

const FileSchema = z.object({
  root: z.string(),
  path: z.string(),
  name: z.string(),
  bytes: z.number(),
  sha256: z.string().optional(),
  kind: z.enum(['diffusion', 'llm', 'lora', 'helper']),
  refs: z
    .array(z.object({ model: z.string(), role: z.string(), variant: z.string().optional() }))
    .optional(),
  /** A file he placed by hand: it ends in a delete for good only when he confirmed it (`forGood`) and the window's end names it. */
  his: z.boolean().optional(),
  /** He confirmed «delete for good» for this file of his, which the bin could not hold. A start moves it home all the same. */
  forGood: z.boolean().optional(),
});
const RecordSchema = z.object({
  id: HoldIdSchema,
  at: z.number(),
  files: z.array(FileSchema),
  /** Set when a failed hold could not move these files home: the start moves them back, never deletes them. */
  stuck: z.boolean().optional(),
});

/** The path of `file` under `base` (its root, or a hold's folder); a path that climbs out or is absolute is refused. */
export const under = (base: string, path: string): string => {
  const parts = path.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..' || part.includes(':'))) {
    throw new AppError('INTERNAL', `The path ${path} is not below a model root`, {
      details: { path },
    });
  }
  return join(base, ...parts);
};

/** Whether `dir` is `folder` or lies above it (a path compare, case-insensitive as Windows is). */
const holds = (dir: string, folder: string): boolean => {
  const [a, b] = [dir.toLowerCase(), folder.toLowerCase()];
  return b === a || b.startsWith(`${a}${sep}`);
};

/**
 * Removes the empty folders above a moved file, up to but never including the type folder under the root (`llm`, `loras`, …), and
 * never a folder in `keep` or above one (a queued download writes there, and its first write would race the removal).
 */
async function pruneEmpty(root: string, file: string, keep: readonly string[]): Promise<void> {
  const typeFolder = join(root, relative(root, file).split(sep)[0] ?? '');
  const kept = keep.map((folder) => join(root, ...folder.split('/')));
  for (let dir = dirname(file); dir !== typeFolder && dir.startsWith(root); dir = dirname(dir)) {
    if (kept.some((folder) => holds(dir, folder))) {
      return;
    }
    try {
      await rmdir(dir);
    } catch {
      return; // not empty (or gone): nothing more to prune
    }
  }
}

/** The error a failed rename becomes: a file open elsewhere is `in-use`. */
const moveFailure = (error: unknown, path: string): AppError => {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'EBUSY' || code === 'EPERM' || code === 'EACCES'
    ? conflictRefusal('in-use', `${path} is open in another program`, { path }, error)
    : new AppError('INTERNAL', `Cannot move ${path}`, { details: { path }, cause: error });
};

/** One root's hold: where its record and files lie. */
const holdPaths = (root: string, id: string): { record: string; folder: string } => ({
  record: join(root, HOLD_FOLDER, `${id}.json`),
  folder: join(root, HOLD_FOLDER, id),
});

/** What a holding folder needs: the writable roots, read at each call, and the clock. */
interface HoldDeps {
  readonly roots: () => readonly string[];
  readonly now?: (() => number) | undefined;
}

/** The writable root a file lies in, spelled as the folder knows it. @throws {AppError} `INTERNAL` for any other. */
const rootOf = (deps: HoldDeps, file: HeldFile): string => {
  const wanted = file.root.toLowerCase();
  const root = deps.roots().find((one) => one.toLowerCase() === wanted);
  if (root === undefined) {
    throw new AppError('INTERNAL', `${file.root} is not a root the studio writes`, {
      details: { root: file.root },
    });
  }
  return root;
};

/** One root's part of a hold: its record, and whether a failed hold left it for the start to move home. */
interface Part {
  readonly root: string;
  readonly record: HoldRecord;
  readonly stuck: boolean;
}

/** The records of hold `id`, one per root that holds part of it. */
async function recordsOf(deps: HoldDeps, id: string): Promise<Part[]> {
  const found: Part[] = [];
  for (const root of deps.roots()) {
    const text = await readFile(holdPaths(root, id).record, 'utf8').catch(() => undefined);
    const parsed = RecordSchema.safeParse(text === undefined ? undefined : safeJson(text));
    if (parsed.success) {
      const { stuck = false, ...record } = parsed.data;
      found.push({ root, record, stuck });
    }
  }
  return found;
}

/** The hold's record across roots as one. */
const merged = (id: HoldId, records: readonly HoldRecord[]): HoldRecord => ({
  id,
  at: Math.min(...records.map((record) => record.at)),
  files: records.flatMap((record) => record.files),
});

/** Removes one root's folder and record of hold `id`, and the hold folder itself once it is empty. */
async function dropHold(root: string, id: string): Promise<void> {
  const { record, folder } = holdPaths(root, id);
  await rm(folder, { recursive: true, force: true });
  await rm(record, { force: true });
  await rmdir(join(root, HOLD_FOLDER)).catch(() => undefined); // not empty: other holds live there
}

/** A file moved by a hold, to move back if the hold fails or is undone. */
interface Moved {
  readonly from: string;
  readonly to: string;
  readonly root: string;
  readonly file: HeldFile;
}

/** Moves the files of a failed hold back, last first; answers those that would not go. */
async function rollBack(moved: readonly Moved[]): Promise<Moved[]> {
  const stuck: Moved[] = [];
  for (const one of [...moved].reverse()) {
    await renameRetrying(one.to, one.from).catch(() => {
      stuck.push(one);
    });
  }
  return stuck;
}

/** Renames `from` to `to`, making the folders above `to`; a file open elsewhere is `in-use`. */
async function move(from: string, to: string): Promise<void> {
  await mkdir(dirname(to), { recursive: true });
  await renameRetrying(from, to).catch((error: unknown) => {
    throw moveFailure(error, from);
  });
}

/** Moves the files into hold `id` and writes the records; all or none. */
async function holdFiles(
  deps: HoldDeps,
  files: readonly HeldFile[],
  keep: readonly string[],
): Promise<HoldRecord> {
  const id = `hold_${randomBytes(8).toString('hex')}`;
  const moved: Moved[] = [];
  // the paths are worked out before anything is written: a root the folder does not write or a path that climbs out moves nothing
  const planned = files.map((file): Moved => {
    const root = rootOf(deps, file);
    return {
      from: under(root, file.path),
      to: under(join(root, HOLD_FOLDER, id), file.path),
      root,
      file,
    };
  });
  const roots = new Set(planned.map((one) => one.root));
  const at = deps.now?.() ?? Date.now();
  try {
    // the record goes first: a crash between it and the rename leaves a record the start settles, so a file of his is never left
    // in a hold nothing knows
    for (const root of roots) {
      const mine = planned.filter((one) => one.root === root).map((one) => one.file);
      await writeAtomic(holdPaths(root, id).record, JSON.stringify({ id, at, files: mine }));
    }
    for (const one of planned) {
      await move(one.from, one.to);
      moved.push(one);
    }
    await Promise.all(moved.map((one) => pruneEmpty(one.root, one.from, keep)));
    return { id, at, files };
  } catch (error) {
    // the hold is dropped only when every file is home again; a file that could not go back stays in its hold, with a `stuck`
    // record of it, and the next start moves it home (never deletes it)
    const stuck = await rollBack(moved);
    for (const root of roots) {
      const mine = stuck.filter((one) => one.root === root).map((one) => one.file);
      const save =
        mine.length === 0
          ? dropHold(root, id)
          : writeAtomic(
              holdPaths(root, id).record,
              JSON.stringify({ id, at: Date.now(), files: mine, stuck: true }),
            );
      await save.catch(() => undefined); // nothing worth more than the original error
    }
    throw error;
  }
}

/** Brings hold `id` back: refused when a path is taken again, before anything moves. */
async function undoHold(deps: HoldDeps, id: HoldId): Promise<HeldFile[]> {
  const parts = await recordsOf(deps, id);
  if (parts.length === 0) {
    throw new AppError('NOT_FOUND', 'The undo window has passed', { details: { holdId: id } });
  }
  const moves = parts.flatMap(({ root, record }) =>
    record.files.map((file) => ({
      file,
      from: under(join(root, HOLD_FOLDER, id), file.path),
      to: under(root, file.path),
    })),
  );
  for (const one of moves) {
    if (await exists(one.to)) {
      throw conflictRefusal('occupied', `${one.file.name} was put back by someone else`, {
        path: one.file.path,
      });
    }
  }
  const restored: typeof moves = [];
  try {
    for (const one of moves) {
      await move(one.from, one.to);
      restored.push(one);
    }
  } catch (error) {
    // all or none, as `holdFiles`: what came back goes into the hold again, so the hold stays one consistent whole
    for (const one of [...restored].reverse()) {
      await move(one.to, one.from).catch(() => undefined); // a file that will not go back stays home; the original error is worth more
    }
    throw error;
  }
  for (const { root } of parts) {
    await dropHold(root, id);
  }
  return moves.map((one) => one.file);
}

/**
 * Moves `files` of the hold home where their place is free: those that went (`moved`) and those that could not (`left`: the place is
 * taken, or the file is open). A file that is no longer in the hold is in neither.
 */
async function bringHome(
  root: string,
  id: string,
  files: readonly HeldFile[],
): Promise<{ moved: HeldFile[]; left: HeldFile[] }> {
  const moved: HeldFile[] = [];
  const left: HeldFile[] = [];
  for (const file of files) {
    const from = under(join(root, HOLD_FOLDER, id), file.path);
    if (!(await exists(from))) {
      continue; // gone from the hold: nothing left to keep
    }
    const to = under(root, file.path);
    try {
      if (await exists(to)) {
        left.push(file);
      } else {
        await move(from, to);
        moved.push(file);
      }
    } catch {
      left.push(file);
    }
  }
  return { moved, left };
}

/** The files of `files` that are in hold `id` of `root` now. */
async function heldIn(root: string, id: string, files: readonly HeldFile[]): Promise<HeldFile[]> {
  const present: HeldFile[] = [];
  for (const file of files) {
    if (await exists(under(join(root, HOLD_FOLDER, id), file.path))) {
      present.push(file);
    }
  }
  return present;
}

/**
 * Whether the window's end deletes `file` of his for good: he confirmed it in the record and the caller names it in `deleting`. A start
 * names nothing, so it deletes nothing of his.
 */
const deletesForGood = (file: HeldFile, deleting: readonly HeldPlace[]): boolean =>
  file.his === true &&
  file.forGood === true &&
  deleting.some(
    (one) => one.root.toLowerCase() === file.root.toLowerCase() && one.path === file.path,
  );

/**
 * Ends one root's part of hold `id`: its files are deleted for good (the record of those is answered) except the files that are his
 * and those of a stuck part: they go home where their place is free and stay held, still stuck, where it is not (nothing of them is
 * ever deleted, but a file of his that he confirmed and `deleting` names). A hold with no record is an orphan folder, deleted whole: a
 * record is written before the first file moves.
 */
async function endPart(
  root: string,
  id: string,
  part: Part | undefined,
  deleting: readonly HeldPlace[] = [],
): Promise<HoldRecord | undefined> {
  if (part === undefined) {
    await dropHold(root, id);
    return undefined;
  }
  const { record, stuck } = part;
  const mine = record.files.filter(
    (file) => stuck || (file.his === true && !deletesForGood(file, deleting)),
  );
  const { left } = await bringHome(root, id, mine);
  const deleted = await heldIn(
    root,
    id,
    record.files.filter((file) => !mine.includes(file)),
  );
  if (left.length === 0) {
    await dropHold(root, id);
  } else {
    for (const file of deleted) {
      await rm(under(join(root, HOLD_FOLDER, id), file.path), { force: true });
    }
    await writeAtomic(
      holdPaths(root, id).record,
      JSON.stringify({ id, at: record.at, files: left, stuck: true }),
    );
  }
  return deleted.length === 0 ? undefined : { ...record, files: deleted };
}

/** Moves the files of hold `id` that are his home, where their place is free, but a confirmed one `deleting` names; answers them. */
async function releaseHis(
  deps: HoldDeps,
  id: HoldId,
  deleting: readonly HeldPlace[],
): Promise<HeldFile[]> {
  const home: HeldFile[] = [];
  for (const { root, record } of await recordsOf(deps, id)) {
    const { moved } = await bringHome(
      root,
      id,
      record.files.filter((file) => file.his === true && !deletesForGood(file, deleting)),
    );
    home.push(...moved);
  }
  return home;
}

/** The ids of the holds now under the roots (a record or a folder), read at once. */
function heldNow(deps: HoldDeps): HoldId[] {
  const ids = new Set<HoldId>();
  for (const root of deps.roots()) {
    let names: string[];
    try {
      names = readdirSync(join(root, HOLD_FOLDER));
    } catch {
      continue; // no holding folder under this root
    }
    for (const name of names) {
      const parsed = HoldIdSchema.safeParse(name.replace(/\.json$/, ''));
      if (parsed.success) {
        ids.add(parsed.data); // a name this module never makes is not ours: left alone
      }
    }
  }
  return [...ids];
}

/** Ends the holds `ids` under every root; the records of those that were deleted. */
async function purgeIds(deps: HoldDeps, ids: readonly HoldId[]): Promise<HoldRecord[]> {
  const records: HoldRecord[] = [];
  for (const id of ids) {
    const parts = await recordsOf(deps, id);
    for (const root of deps.roots()) {
      const part = parts.find((one) => one.root === root);
      if (part === undefined && !(await exists(holdPaths(root, id).folder))) {
        continue; // this root holds nothing of it
      }
      const record = await endPart(root, id, part);
      if (record !== undefined) {
        records.push(record);
      }
    }
  }
  return records;
}

/**
 * core's `HoldingFolder` over the writable model roots `roots()` (read at each call): a hold is a rename into
 * `<root>\.onart-deleted\<id>\<path>` beside a `<id>.json` record of what it holds, so it costs no space and undoes byte for byte
 * (same file, same mtime). Moves are all or none, the undo too. The folders a move empties are removed up to the type folder.
 * A file a failed hold could not move home is recorded `stuck`: the start moves it back and never deletes it. A file of his (`his`)
 * is never deleted either: when its hold ends it is moved home (`release`, `purge`, the start), and the record is written before the
 * first file moves. The one exception is a file he confirmed (`forGood`) that the caller of `release` and `purge` names in `deleting` at
 * the window's end; the start never names one, so it moves every file of his home, a confirmed one too.
 */
export function makeHoldingFolder(deps: HoldDeps): HoldingFolder {
  return {
    hold: (files, keep = []) => holdFiles(deps, files, keep),
    undo: (id) => undoHold(deps, id),
    purge: async (id, deleting) => {
      const parts = await recordsOf(deps, id);
      const records: HoldRecord[] = [];
      for (const { root } of parts) {
        const record = await endPart(
          root,
          id,
          parts.find((one) => one.root === root),
          deleting,
        );
        if (record !== undefined) {
          records.push(record);
        }
      }
      return records.length === 0 ? undefined : merged(id, records);
    },
    release: (id, deleting = []) => releaseHis(deps, id, deleting),
    heldIds: () => heldNow(deps),
    purgeHolds: (ids) => purgeIds(deps, ids),
  };
}

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined; // a broken record is an orphan: its folder is purged without cleanup
  }
};
