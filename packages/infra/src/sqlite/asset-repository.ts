import { AppError, AssetSchema, pathPairFromWindows } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { Asset } from '@onart/contracts';
import type { AssetMove, AssetRepository } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const AssetRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  sha256: z.string(),
  name: z.string(),
  format: z.string(),
  width: z.number(),
  height: z.number(),
  path: z.string(),
  created_at: z.string(),
});

const COLUMNS = 'id, project_id, sha256, name, format, width, height, path, created_at';

/** A row as an `Asset`, checked against the contract on read; `path` is the Windows path. */
const toAsset = (row: unknown): Asset => {
  const parsed = AssetRowSchema.parse(row);
  return AssetSchema.parse({
    id: parsed.id,
    projectId: parsed.project_id,
    sha256: parsed.sha256,
    name: parsed.name,
    format: parsed.format,
    width: parsed.width,
    height: parsed.height,
    path: pathPairFromWindows(parsed.path),
    createdAt: parsed.created_at,
  });
};

const MovingSchema = z.object({ moving: z.string().nullable() });
const AssetMoveSchema = z.object({ from: z.string(), to: z.string() });

/** The journal of a row's `moving` column; `undefined` when the row is in no move. */
const movingOf = (row: unknown): AssetMove | undefined => {
  const { moving } = MovingSchema.parse(row);
  return moving === null ? undefined : AssetMoveSchema.parse(JSON.parse(moving));
};

/** The journal of the assets' file moves over their `moving` column (migration 028): `markMove`, `pendingMove`, `listMoves`. */
const assetMoves = (
  db: DatabaseSync,
): Pick<AssetRepository, 'markMove' | 'pendingMove' | 'listMoves'> => {
  const mark = db.prepare('UPDATE assets SET moving = :moving WHERE id = :id');
  const marked = db.prepare(
    `SELECT ${COLUMNS}, moving FROM assets WHERE moving IS NOT NULL ORDER BY rowid`,
  );
  const markOf = db.prepare('SELECT moving FROM assets WHERE id = ?');
  return {
    markMove: (id, change) => {
      const moving = change === undefined ? null : JSON.stringify(change);
      if (Number(mark.run({ id, moving }).changes) === 0) {
        throw new AppError('NOT_FOUND', `No asset ${id}`, { details: { id } });
      }
    },
    pendingMove: (id) => {
      const row = markOf.get(id);
      return row === undefined ? undefined : movingOf(row);
    },
    listMoves: () =>
      marked.all().flatMap((row) => {
        const found = movingOf(row);
        return found === undefined ? [] : [{ asset: toAsset(row), move: found }];
      }),
  };
};

/** core's `AssetRepository` over the `assets` table (migration 003). */
export const makeSqliteAssets = (db: DatabaseSync): AssetRepository => {
  const byId = db.prepare(`SELECT ${COLUMNS} FROM assets WHERE id = ?`);
  const byHash = db.prepare(`SELECT ${COLUMNS} FROM assets WHERE project_id = ? AND sha256 = ?`);
  const byProject = db.prepare(
    `SELECT ${COLUMNS} FROM assets WHERE project_id = ? ORDER BY created_at, rowid`,
  );
  // SQLite's own lower() folds ASCII only, so a Cyrillic folder differing in case would pass for another path:
  // Windows compares paths without case for every script, as JavaScript's toLowerCase() does
  db.function('path_lower', { deterministic: true }, (text) =>
    typeof text === 'string' ? text.toLowerCase() : text,
  );
  const byPath = db.prepare(`SELECT ${COLUMNS} FROM assets WHERE path_lower(path) = path_lower(?)`);
  // the statement that writes the new place also ends the journal of the move (or writes an adoption's pending source): no
  // second write to keep in step
  const move = db.prepare(
    'UPDATE assets SET project_id = :projectId, path = :path, moving = :moving WHERE id = :id',
  );
  const drop = db.prepare('DELETE FROM assets WHERE id = ?');
  const insert = db.prepare(
    `INSERT INTO assets (${COLUMNS}) VALUES (:id, :projectId, :sha256, :name, :format, :width, :height, :path, :createdAt)`,
  );
  const one = (row: unknown): Asset | undefined => (row === undefined ? undefined : toAsset(row));
  return {
    findById: (id) => one(byId.get(id)),
    findByHash: (projectId, sha256) => one(byHash.get(projectId, sha256)),
    listByProject: (projectId) => byProject.all(projectId).map(toAsset),
    findByPath: (path) => byPath.all(path).map(toAsset),
    reparent: (id, projectId, path, pending) => {
      const held = byId.get(id);
      if (held === undefined) {
        throw new AppError('NOT_FOUND', `No asset ${id}`, { details: { id } });
      }
      writeOrThrow(
        () => {
          move.run({
            id,
            projectId,
            path,
            moving: pending === undefined ? null : JSON.stringify(pending),
          });
        },
        `The project already has an asset with the hash ${toAsset(held).sha256}`,
        { projectId },
      );
    },
    ...assetMoves(db),
    remove: (id) => {
      drop.run(id);
    },
    insert: (asset) => {
      writeOrThrow(
        () => {
          insert.run({
            id: asset.id,
            projectId: asset.projectId,
            sha256: asset.sha256,
            name: asset.name,
            format: asset.format,
            width: asset.width,
            height: asset.height,
            path: asset.path.win,
            createdAt: asset.createdAt,
          });
        },
        `The project already has an asset with the hash ${asset.sha256}`,
        { projectId: asset.projectId, sha256: asset.sha256 },
      );
    },
  };
};
