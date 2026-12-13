import { Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { ModelOrigin, ModelOriginStore } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const RowSchema = z.object({
  sha256: Sha256Schema,
  path: z.string(),
  bytes: z.number().int(),
});

/**
 * core's `ModelOriginStore` over the `model_origins` table (migration 036), one row per file by its sha256 and path: `put` replaces the
 * rows the same path had, `remove` ends the rows of a path whatever its case.
 */
export const makeSqliteModelOrigins = (db: DatabaseSync): ModelOriginStore => {
  // SQLite's own lower() folds ASCII only; Windows compares paths without case for every script, as JavaScript does
  db.function('path_lower', { deterministic: true }, (text) =>
    typeof text === 'string' ? text.toLowerCase() : text,
  );
  const every = db.prepare('SELECT sha256, path, bytes FROM model_origins ORDER BY path, sha256');
  const drop = db.prepare('DELETE FROM model_origins WHERE path_lower(path) = path_lower(?)');
  const insert = db.prepare(
    'INSERT OR REPLACE INTO model_origins (sha256, path, bytes) VALUES (:sha256, :path, :bytes)',
  );
  return {
    all: () => every.all().map((row): ModelOrigin => RowSchema.parse(row)),
    put: (origin) => {
      writeOrThrow(
        () => {
          db.exec('BEGIN');
          try {
            drop.run(origin.path);
            insert.run({ ...origin });
            db.exec('COMMIT');
          } catch (error) {
            db.exec('ROLLBACK');
            throw error;
          }
        },
        `The origin of ${origin.path} could not be saved`,
        { path: origin.path },
      );
    },
    remove: (path) => {
      writeOrThrow(
        () => {
          drop.run(path);
        },
        'An origin could not be removed',
        { path },
      );
    },
  };
};
