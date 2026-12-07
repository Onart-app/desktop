import { once } from 'node:events';
import { createWriteStream, existsSync } from 'node:fs';
import { link, mkdir, open, rm, rmdir, stat, statfs, writeFile } from 'node:fs/promises';
import { dirname, extname } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { AppError, isRecord, TRANSFER_VERSION, TransferManifestSchema } from '@onart/contracts';
import { GALLERY_TABLES, isWithinFolder, narrowGallery, planGalleryImport } from '@onart/core';
import { z } from 'zod';

import { codeOf } from '../models/download-errors.ts';
import { inTransaction } from '../sqlite/transaction.ts';
import { createArchive, notOurs, openArchive } from './archive.ts';

import type { TransferManifest, TransferWorkspace } from '@onart/contracts';
import type { GalleryImportHere, GalleryRows, IdGen, Row } from '@onart/core';
import type { FileHandle } from 'node:fs/promises';
import type { DatabaseSync } from 'node:sqlite';

/** The first entry of both transfer files. */
export const MANIFEST_ENTRY = 'manifest.json';
/** The gallery file's rows and its list of files. */
const ROWS_ENTRY = 'rows.json';

/** A file a gallery file carries: its entry, the path it had and its size. */
interface CarriedFile {
  readonly entry: string;
  readonly path: string;
  readonly bytes: number;
}

/** What a gallery export collected: the rows, the files they name, and each workspace's frames and bytes. */
export interface CollectedGallery {
  readonly rows: GalleryRows;
  readonly files: readonly CarriedFile[];
  readonly workspaces: readonly TransferWorkspace[];
  /** The frames of the chosen workspaces left out because a file of theirs is missing, lies outside its project or is moving. */
  readonly skipped: number;
}

/** Where and by what the file was made: the manifest's head. */
export interface Made {
  readonly app: string;
  readonly pc: string;
  readonly createdAt: string;
}

/** The progress of a long act: the bytes done of the total. */
export type Progress = (done: number, total: number) => void;

const RowsDocumentSchema = z.object({
  rows: z.record(
    z.string(),
    z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
  ),
  files: z.array(
    z.object({ entry: z.string().min(1), path: z.string().min(1), bytes: z.int().nonnegative() }),
  ),
});

const rowsOf = (db: DatabaseSync, table: string, where = '1'): Row[] =>
  db.prepare(`SELECT * FROM ${table} WHERE ${where} ORDER BY rowid`).all() as Row[];

/** Everything of the user's gallery the database holds: his workspaces, the projects not deleted, the frames out of the trash. */
const storedRows = (db: DatabaseSync): GalleryRows => ({
  ...(Object.fromEntries(GALLERY_TABLES.map((table) => [table, rowsOf(db, table)])) as Record<
    (typeof GALLERY_TABLES)[number],
    Row[]
  >),
  workspaces: rowsOf(db, 'workspaces', "kind = 'normal'"),
  projects: rowsOf(db, 'projects', 'deleted_at IS NULL'),
  frames: rowsOf(db, 'frames', "status = 'active'"),
  presets: rowsOf(db, 'presets', 'project_id IS NOT NULL'),
});

/** The image and sidecar a frame row names, or none when its files are on their way somewhere (an unfinished move). */
const frameFiles = (frame: Row): string[] => {
  let data: unknown;
  try {
    data = JSON.parse(String(frame.data));
  } catch {
    return []; // a row whose document does not read names no file, and its frame is left out
  }
  if (!isRecord(data) || data.moving !== undefined || !isRecord(data.files)) {
    return [];
  }
  return [data.files.image, data.files.sidecar].flatMap((pair) =>
    isRecord(pair) && typeof pair.win === 'string' ? [pair.win] : [],
  );
};

/** The size of a file, or `undefined` when there is none to read. */
const sizeOf = async (path: string): Promise<number | undefined> => {
  try {
    const facts = await stat(path);
    return facts.isFile() ? facts.size : undefined;
  } catch {
    return undefined; // a file not there is left out of the export, with its frame
  }
};

/**
 * The gallery of the chosen workspaces (all when absent) as an export carries it: a frame whose picture or sidecar is missing,
 * lies outside its project's folder or is moving is left out with what hangs from it, as is a reference whose file is missing.
 */
export const collectGallery = async (
  db: DatabaseSync,
  workspaces?: readonly string[],
): Promise<CollectedGallery> => {
  const stored = storedRows(db);
  const roots = new Map(stored.projects.map((row) => [row.id, String(row.output_root)]));
  const sizes = new Map<string, number>();
  const readable = async (path: string, project: Row[string] | undefined): Promise<boolean> => {
    const root = roots.get(project ?? null);
    const size = root !== undefined && isWithinFolder(path, root) ? await sizeOf(path) : undefined;
    if (size !== undefined) {
      sizes.set(path, size);
    }
    return size !== undefined;
  };
  const kept = new Set<Row['id']>();
  for (const frame of stored.frames) {
    const files = frameFiles(frame);
    const ok =
      files.length === 2 &&
      (await Promise.all(files.map((one) => readable(one, frame.project_id))));
    if (ok !== false && ok.every(Boolean)) {
      kept.add(frame.id ?? null);
    }
  }
  const narrowed = narrowGallery(stored, workspaces, (frame) => kept.has(frame.id ?? null));
  const assets: Row[] = [];
  for (const asset of narrowed.assets) {
    if (await readable(String(asset.path), asset.project_id)) {
      assets.push(asset);
    }
  }
  const rows = { ...narrowed, assets };
  const paths = [...rows.frames.flatMap(frameFiles), ...assets.map((asset) => String(asset.path))];
  const files = paths.map((path, index) => ({
    entry: `files/${String(index)}${extname(path).toLowerCase()}`,
    path,
    bytes: sizes.get(path) ?? 0,
  }));
  const skipped = narrowGallery(stored, workspaces).frames.length - narrowed.frames.length;
  return { rows, files, workspaces: workspaceFacts(rows, sizes), skipped };
};

/** Each workspace's look, frames and bytes. */
const workspaceFacts = (
  rows: GalleryRows,
  sizes: ReadonlyMap<string, number>,
): TransferWorkspace[] =>
  rows.workspaces.map((space) => {
    const projects = new Set(
      rows.projects.filter((row) => row.workspace_id === space.id).map((row) => row.id),
    );
    const frames = rows.frames.filter((row) => projects.has(row.project_id ?? null));
    const assets = rows.assets.filter((row) => projects.has(row.project_id ?? null));
    const bytes = [...frames.flatMap(frameFiles), ...assets.map((row) => String(row.path))].reduce(
      (sum, path) => sum + (sizes.get(path) ?? 0),
      0,
    );
    return {
      id: String(space.id) as TransferWorkspace['id'],
      name: String(space.name),
      icon: space.icon === null || space.icon === undefined ? null : String(space.icon),
      color: space.color === null || space.color === undefined ? null : String(space.color),
      frames: frames.length,
      bytes,
    };
  });

/** Writes `file` from a part that becomes it only when whole: a failure or an abort removes the part and writes nothing. */
export const writeWhole = async (
  file: string,
  write: (part: string) => Promise<void>,
): Promise<number> => {
  const part = `${file}.part`;
  try {
    await write(part);
    // a hard link claims the name only when it is free: a file of that name is never replaced
    await link(part, file);
    return (await stat(file)).size;
  } finally {
    await rm(part, { force: true });
  }
};

/** Writes the gallery file of what `collectGallery` gathered; `progress` hears the bytes of the pictures copied. */
export const writeGalleryFile = (
  collected: CollectedGallery,
  file: string,
  made: Made,
  { signal, progress }: { readonly signal: AbortSignal; readonly progress: Progress },
): Promise<number> =>
  writeWhole(file, async (part) => {
    const archive = await createArchive(part);
    try {
      const manifest: TransferManifest = {
        format: 'onart-gallery',
        version: TRANSFER_VERSION,
        ...made,
        workspaces: [...collected.workspaces],
        frames: collected.rows.frames.length,
        bytes: collected.files.reduce((sum, one) => sum + one.bytes, 0),
      };
      await archive.addBytes(MANIFEST_ENTRY, Buffer.from(JSON.stringify(manifest)));
      await archive.addBytes(
        ROWS_ENTRY,
        Buffer.from(JSON.stringify({ rows: collected.rows, files: collected.files })),
      );
      let done = 0;
      for (const one of collected.files) {
        await archive.addFile(one.entry, one.path, signal, (bytes) => {
          done += bytes;
          progress(done, manifest.bytes);
        });
      }
      await archive.close();
    } catch (error) {
      await archive.abort();
      throw error;
    }
  });

/** Reads a transfer file's manifest. @throws {AppError} `INVALID_INPUT` (`format`) for a file not ours or of a newer layout */
export const readManifest = async (file: string): Promise<TransferManifest> => {
  const archive = await openArchive(file);
  let manifest: TransferManifest;
  try {
    manifest = TransferManifestSchema.parse(
      JSON.parse((await archive.bytes(MANIFEST_ENTRY)).toString('utf8')),
    );
  } catch (error) {
    throw error instanceof AppError ? error : notOurs(file, 'its manifest does not read');
  }
  if (manifest.version > TRANSFER_VERSION) {
    throw notOurs(file, `it was written by a newer Onart (layout ${String(manifest.version)})`);
  }
  return manifest;
};

/** What a gallery import needs of the studio beyond the database: its gallery folder, its ids and the stop. */
export interface GalleryImportOptions {
  readonly db: DatabaseSync;
  readonly file: string;
  readonly workspaces?: readonly string[] | undefined;
  readonly gallery: string;
  readonly ids: IdGen;
  readonly signal: AbortSignal;
  readonly progress: Progress;
}

/** What a gallery import added. */
export interface GalleryImported {
  readonly frames: number;
  readonly workspaces: number;
  readonly bytes: number;
}

/** What the studio holds that an import must not take: names, slugs and the place after its last workspace. */
const hereOf = (db: DatabaseSync, gallery: string, ids: IdGen): GalleryImportHere => ({
  workspaceNames: (db.prepare('SELECT name FROM workspaces').all() as { name: string }[]).map(
    (row) => row.name,
  ),
  slugs: (db.prepare('SELECT slug FROM projects').all() as { slug: string }[]).map(
    (row) => row.slug,
  ),
  gallery,
  rootTaken: (root) => existsSync(root),
  firstPosition: (
    db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM workspaces').get() as {
      next: number;
    }
  ).next,
  ids,
});

/**
 * Refuses rows that name a column `table` does not have: a column's name goes into the statement itself, so a file's own names never
 * reach SQL unchecked (an unknown name would also make the insert fail after the pictures were copied).
 * @throws {AppError} `INVALID_INPUT` (`format`)
 */
export const refuseForeignColumns = (
  db: DatabaseSync,
  file: string,
  table: string,
  rows: readonly Readonly<Record<string, unknown>>[],
): void => {
  const known = new Set(
    (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((one) => one.name),
  );
  const foreign = rows.flatMap((row) => Object.keys(row)).find((column) => !known.has(column));
  if (foreign !== undefined) {
    throw notOurs(file, `its ${table} name a column this studio does not have (${foreign})`);
  }
};

/** Inserts the rows table by table in one transaction. */
const insertRows = (db: DatabaseSync, rows: GalleryRows): void => {
  inTransaction(
    db,
    () => {
      for (const table of GALLERY_TABLES) {
        for (const row of rows[table]) {
          const columns = Object.keys(row);
          db.prepare(
            `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`,
          ).run(...columns.map((column) => row[column] ?? null));
        }
      }
    },
    'The gallery could not be added',
  );
};

/** Removes what a failed import wrote: its files, then the folders it made, deepest first, each only when empty. */
const undoFiles = async (files: readonly string[], folders: readonly string[]): Promise<void> => {
  await Promise.all(files.map((one) => rm(one, { force: true })));
  for (const folder of [...folders].sort((a, b) => b.length - a.length)) {
    await rmdir(folder).catch(() => undefined); // a folder something else put a file in stays, with that file
  }
};

/** The room on the gallery's drive; refuses an import that would not fit. */
const refuseShortRoom = async (gallery: string, needed: number): Promise<void> => {
  let free: number | undefined;
  try {
    const facts = await statfs(existsSync(gallery) ? gallery : dirname(gallery));
    free = facts.bavail * facts.bsize;
  } catch {
    free = undefined; // the room cannot be told: the copy itself fails when it runs out
  }
  if (free !== undefined && free < needed) {
    throw new AppError(
      'CONFLICT',
      `The gallery's drive has ${String(free)} bytes free; the file needs ${String(needed)}`,
      {
        details: { reason: 'low-disk' },
      },
    );
  }
};

/**
 * Adds a gallery file's chosen workspaces to the studio, adding only: every row a new id, each workspace a new one, each project a
 * new folder in `gallery` (no file is ever written over: each goes onto a name that is not there), every sidecar following its
 * project. The files are copied first and the rows written in one transaction at the end; a failure or an abort removes every
 * file and folder it made and adds no row.
 * @throws {AppError} `INVALID_INPUT` (`format`) for a file not ours, `CONFLICT` (`low-disk`) when the drive has no room
 */
export const importGalleryFile = async (
  options: GalleryImportOptions,
): Promise<GalleryImported> => {
  const { db, file, gallery, signal, progress } = options;
  const manifest = await readManifest(file);
  if (manifest.format !== 'onart-gallery') {
    throw notOurs(file, 'it holds settings, not a gallery');
  }
  const archive = await openArchive(file);
  const parsed = RowsDocumentSchema.safeParse(
    JSON.parse((await archive.bytes(ROWS_ENTRY)).toString('utf8')),
  );
  if (!parsed.success) {
    throw notOurs(file, 'its rows do not read');
  }
  const stored = Object.fromEntries(
    GALLERY_TABLES.map((table) => [table, parsed.data.rows[table] ?? []]),
  ) as unknown as GalleryRows;
  const rows = narrowGallery(stored, options.workspaces);
  const wanted = new Set([
    ...rows.frames.flatMap(frameFiles),
    ...rows.assets.map((row) => String(row.path)),
  ]);
  const files = parsed.data.files.filter((one) => wanted.has(one.path));
  const total = files.reduce((sum, one) => sum + one.bytes, 0);
  for (const table of GALLERY_TABLES) {
    refuseForeignColumns(db, file, table, rows[table]);
  }
  await refuseShortRoom(gallery, total);
  const plan = planGalleryImport(rows, hereOf(db, gallery, options.ids));
  const written: string[] = [];
  const folders: string[] = [];
  let done = 0;
  const step = (bytes: number): void => {
    done += bytes;
    progress(done, total);
  };
  try {
    for (const one of files) {
      signal.throwIfAborted();
      const target = plan.placeOf(one.path);
      if (target === undefined) {
        throw notOurs(file, `${one.path} lies in no project it carries`);
      }
      // the folders are told before they are made: `mkdir` names the first one it made in a long-path form (`\\?\E:\…`)
      folders.push(...foldersMissing(dirname(target)));
      await mkdir(dirname(target), { recursive: true });
      await copyOne({ archive, entry: one, target, plan, signal, step, written });
    }
    signal.throwIfAborted();
    insertRows(db, plan.rows);
  } catch (error) {
    await undoFiles(written, folders);
    throw error;
  }
  return { frames: plan.rows.frames.length, workspaces: plan.rows.workspaces.length, bytes: total };
};

/** One file of the gallery file put at its new place. */
interface CopyOne {
  readonly archive: Awaited<ReturnType<typeof openArchive>>;
  readonly entry: CarriedFile;
  readonly target: string;
  readonly plan: ReturnType<typeof planGalleryImport>;
  readonly signal: AbortSignal;
  readonly step: (bytes: number) => void;
  /** The files the import made, for its undo: `target` joins it once it is ours. */
  readonly written: string[];
}

/** The refusal of a place another file holds: never written over, and never removed by the undo, since it is not ours. */
const occupied = (target: string): AppError =>
  new AppError('CONFLICT', `${target} is there already`, { details: { reason: 'occupied' } });

/** Creates `target`, which must not exist: a file already there (put by something else, even a moment ago) is refused as not ours. */
const claim = async (target: string): Promise<FileHandle> => {
  try {
    return await open(target, 'wx');
  } catch (error) {
    throw codeOf(error) === 'EEXIST' ? occupied(target) : error;
  }
};

/**
 * Writes one carried file at `target`, a sidecar with its ids and paths made this studio's. The place is claimed by creating the
 * file, so only a file this import created joins `written`; the file is closed before the call ends, even when it fails, so the
 * undo's removal takes it and its folder at once (Windows keeps an open file, and so its folder, until its last handle closes).
 */
const copyOne = async ({
  archive,
  entry,
  target,
  plan,
  signal,
  step,
  written,
}: CopyOne): Promise<void> => {
  await (await claim(target)).close();
  written.push(target);
  if (target.toLowerCase().endsWith('.json')) {
    const document: unknown = JSON.parse((await archive.bytes(entry.entry)).toString('utf8'));
    await writeFile(target, `${JSON.stringify(plan.rewrite(document), null, 2)}\n`);
    step(entry.bytes);
    return;
  }
  const source = await archive.stream(entry.entry, step);
  const out = createWriteStream(target);
  try {
    await pipeline(source, out, { signal });
  } finally {
    if (!out.closed) {
      await once(out, 'close');
    }
  }
};

/** Every folder from `folder` up that is not there yet: what a `mkdir` of it would make. */
const foldersMissing = (folder: string): string[] => {
  const out: string[] = [];
  for (let one = folder; !existsSync(one) && one !== dirname(one); one = dirname(one)) {
    out.push(one);
  }
  return out;
};
