import { AppError } from '@onart/contracts';
import {
  isWithinFolder,
  makeGalleryRebase,
  projectNotFound,
  rebaseFrameDocument,
  rebaseJsonPaths,
} from '@onart/core';
import { z } from 'zod';

import { inTransaction } from './transaction.ts';

import type { ProjectId } from '@onart/contracts';
import type { GalleryRebase, GalleryStore } from '@onart/core';
import type { DatabaseSync, StatementSync } from 'node:sqlite';

const ProjectRowSchema = z.object({ id: z.string(), output_root: z.string() });
const PlaceRowSchema = z.object({ id: z.string(), storage_root: z.string() });
const FrameRowSchema = z.object({ id: z.string(), data: z.string() });
const AssetRowSchema = z.object({ id: z.string(), path: z.string() });
const JobRowSchema = z.object({
  id: z.string(),
  resolved: z.string(),
  postprocess: z.string().nullable(),
});
const SidecarPathSchema = z.object({ files: z.object({ sidecar: z.object({ win: z.string() }) }) });
const FramePathsSchema = z.object({
  files: z.object({ image: z.object({ win: z.string() }), sidecar: z.object({ win: z.string() }) }),
  moving: z
    .object({
      image: z.string(),
      sidecar: z.string(),
      from: z.object({ image: z.string(), sidecar: z.string() }).optional(),
    })
    .optional()
    .catch(undefined),
});

/** Where a path column lives: the schema of its rows, its name and the UPDATE that sets it by id. */
interface ColumnWriter<Column extends string> {
  readonly schema: z.ZodType<Record<Column, string> & { id: string }>;
  readonly column: Column;
  readonly update: StatementSync;
}

/** Rebases one path column of `rows` (each parsed with `schema`, named by `id`) and updates the rows whose path moved. */
const rewriteColumn = <Column extends string>(
  rows: readonly unknown[],
  { schema, column, update }: ColumnWriter<Column>,
  rebase: GalleryRebase,
): number => {
  let count = 0;
  for (const raw of rows) {
    const row = schema.parse(raw);
    const moved = rebase(row[column]);
    if (moved !== undefined) {
      update.run(moved, row.id);
      count += 1;
    }
  }
  return count;
};

/** The writers of one table each: they take the rows a SELECT gave and the rebase, and answer how many rows changed. */
const makeRewriters = (db: DatabaseSync) => {
  const setRoot = db.prepare('UPDATE projects SET output_root = ? WHERE id = ?');
  const setFrame = db.prepare('UPDATE frames SET data = ? WHERE id = ?');
  const setAsset = db.prepare('UPDATE assets SET path = ? WHERE id = ?');
  const setJob = db.prepare('UPDATE jobs SET resolved = ?, postprocess = ? WHERE id = ?');
  const setPlace = db.prepare('UPDATE workspaces SET storage_root = ? WHERE id = ?');
  const placesOf = db.prepare(
    'SELECT id, storage_root FROM workspaces WHERE storage_root IS NOT NULL',
  );
  return {
    setRoot,
    /** Moves each workspace's own storage place: one inside the moved gallery follows it. */
    places: (rebase: GalleryRebase): number =>
      rewriteColumn(
        placesOf.all(),
        { schema: PlaceRowSchema, column: 'storage_root', update: setPlace },
        rebase,
      ),
    roots: (rows: readonly unknown[], rebase: GalleryRebase): number =>
      rewriteColumn(
        rows,
        { schema: ProjectRowSchema, column: 'output_root', update: setRoot },
        rebase,
      ),
    /** Moves each frame's `files`; `sidecars` (when given) collects where every frame's sidecar lies afterwards. */
    frames: (rows: readonly unknown[], rebase: GalleryRebase, sidecars?: string[]): number => {
      let count = 0;
      for (const raw of rows) {
        const row = FrameRowSchema.parse(raw);
        const document: unknown = JSON.parse(row.data);
        const moved = rebaseFrameDocument(document, rebase);
        if (moved !== undefined) {
          setFrame.run(JSON.stringify(moved), row.id);
          count += 1;
        }
        const sidecar = SidecarPathSchema.safeParse(moved ?? document);
        if (sidecars !== undefined && sidecar.success) {
          sidecars.push(sidecar.data.files.sidecar.win);
        }
      }
      return count;
    },
    assets: (rows: readonly unknown[], rebase: GalleryRebase): number =>
      rewriteColumn(rows, { schema: AssetRowSchema, column: 'path', update: setAsset }, rebase),
    /** Moves the paths anywhere inside a job's `resolved` and `postprocess` JSON. */
    jobs: (rows: readonly unknown[], rebase: GalleryRebase): number => {
      let count = 0;
      for (const raw of rows) {
        const row = JobRowSchema.parse(raw);
        const resolved = rebaseJsonPaths(JSON.parse(row.resolved), rebase);
        const postprocess =
          row.postprocess === null
            ? undefined
            : rebaseJsonPaths(JSON.parse(row.postprocess), rebase);
        if (resolved !== undefined || postprocess !== undefined) {
          setJob.run(
            resolved === undefined ? row.resolved : JSON.stringify(resolved),
            postprocess === undefined ? row.postprocess : JSON.stringify(postprocess),
            row.id,
          );
          count += 1;
        }
      }
      return count;
    },
  };
};

/** The files of the frames in `rows` (a SELECT of `id, data`) as the rows name them; a row that is not a frame document has none. */
const framePathsOf = (rows: readonly unknown[]): ReturnType<GalleryStore['framePaths']> =>
  rows.flatMap((raw) => {
    const parsed = FramePathsSchema.safeParse(JSON.parse(FrameRowSchema.parse(raw).data));
    return parsed.success
      ? [
          {
            image: parsed.data.files.image.win,
            sidecar: parsed.data.files.sidecar.win,
            ...(parsed.data.moving === undefined ? {} : { moving: parsed.data.moving }),
          },
        ]
      : [];
  });

/** Every path the frames in `rows` name: their image and sidecar, and the places of an unfinished file move. */
const frameFilesOf = (rows: readonly unknown[]): string[] =>
  framePathsOf(rows).flatMap(({ image, sidecar, moving }) => [
    image,
    sidecar,
    ...(moving === undefined
      ? []
      : [
          moving.image,
          moving.sidecar,
          ...(moving.from === undefined ? [] : [moving.from.image, moving.from.sidecar]),
        ]),
  ]);

/** The file of each asset in `rows` (a SELECT of `id, path`). */
const assetFilesOf = (rows: readonly unknown[]): string[] =>
  rows.map((raw) => AssetRowSchema.parse(raw).path);

/**
 * core's `GalleryStore` over the studio database: the move of the gallery rewrites the
 * `projects.output_root`, the `files` of every frame's JSON and every `assets.path` of the moved
 * projects, and the `files` of every trashed frame in the gallery's shared trash, inside ONE `BEGIN IMMEDIATE`
 * transaction. Rows of other projects, the turns and the
 * jobs (history: their `resolved` JSON keeps the paths of its day) are not touched by a move; the
 * sidecars on disk are rewritten by the copy. `rebaseAll` (a renamed data dir) rewrites
 * ALL rows the same way, jobs' paths included.
 */
export const makeSqliteGalleryStore = (db: DatabaseSync): GalleryStore => {
  const rewrite = makeRewriters(db);
  const project = db.prepare('SELECT id, output_root FROM projects WHERE id = ?');
  const frames = db.prepare('SELECT id, data FROM frames WHERE project_id = ?');
  const assets = db.prepare('SELECT id, path FROM assets WHERE project_id = ?');
  const trashed = db.prepare("SELECT id, data FROM frames WHERE status = 'trashed'");
  const every = {
    projects: db.prepare('SELECT id, output_root FROM projects'),
    frames: db.prepare('SELECT id, data FROM frames'),
    assets: db.prepare('SELECT id, path FROM assets'),
    jobs: db.prepare('SELECT id, resolved, postprocess FROM jobs'),
  };

  const rewriteProject = (id: ProjectId, rebase: GalleryRebase): void => {
    const row = project.get(id);
    if (row === undefined) {
      throw projectNotFound(id);
    }
    const moved = rebase(ProjectRowSchema.parse(row).output_root);
    if (moved === undefined) {
      throw new AppError('INTERNAL', `The output root of ${id} is not in the moved gallery`, {
        details: { id },
      });
    }
    rewrite.setRoot.run(moved, id);
  };

  const live = db.prepare(
    "SELECT id, data FROM frames WHERE project_id = ? AND status != 'purged'",
  );

  return {
    framePaths: (projectId) => framePathsOf(live.all(projectId)),
    namedPaths: (folder) =>
      [...frameFilesOf(every.frames.all()), ...assetFilesOf(every.assets.all())].filter((path) =>
        isWithinFolder(path, folder),
      ),
    rebaseAll: (rebase) =>
      inTransaction(
        db,
        () => {
          const sidecars: string[] = [];
          rewrite.places(rebase);
          return {
            projects: rewrite.roots(every.projects.all(), rebase),
            frames: rewrite.frames(every.frames.all(), rebase, sidecars),
            assets: rewrite.assets(every.assets.all(), rebase),
            jobs: rewrite.jobs(every.jobs.all(), rebase),
            sidecars,
          };
        },
        'The stored paths could not be rewritten',
      ),
    relocate: ({ from, to, projectIds, trash }) => {
      const rebase = makeGalleryRebase(from, to);
      const trashTo = rebase(trash);
      return inTransaction(
        db,
        () => {
          let frameCount = 0;
          let assetCount = 0;
          for (const id of projectIds) {
            rewriteProject(id, rebase);
            frameCount += rewrite.frames(frames.all(id), rebase);
            assetCount += rewrite.assets(assets.all(id), rebase);
          }
          // the shared trash holds frames of every project, tombstones and projects outside the gallery too
          if (trashTo !== undefined) {
            frameCount += rewrite.frames(trashed.all(), makeGalleryRebase(trash, trashTo));
          }
          rewrite.places(rebase);
          return { projects: projectIds.length, frames: frameCount, assets: assetCount };
        },
        'The gallery rows could not be rewritten',
      );
    },
  };
};
