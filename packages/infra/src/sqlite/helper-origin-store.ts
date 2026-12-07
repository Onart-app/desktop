import { HelperKindSchema, HelperSourceSchema, Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { HelperOrigin, HelperOriginStore } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const RowSchema = z.object({
  sha256: Sha256Schema,
  kind: HelperKindSchema,
  folder: z.string(),
  file: z.string(),
  bytes: z.number().int(),
  source: HelperSourceSchema,
  url: z.string(),
});

/**
 * core's `HelperOriginStore` over the `helper_origins` table (migrations 027 and 033), keyed by the file's sha256: `put` replaces the row with the
 * same hash, `remove` ends it.
 */
export const makeSqliteHelperOrigins = (db: DatabaseSync): HelperOriginStore => {
  const every = db.prepare('SELECT * FROM helper_origins ORDER BY kind, file, sha256');
  const drop = db.prepare('DELETE FROM helper_origins WHERE sha256 = ?');
  const upsert = db.prepare(
    `INSERT INTO helper_origins (sha256, kind, folder, file, bytes, source, url)
     VALUES (:sha256, :kind, :folder, :file, :bytes, :source, :url)
     ON CONFLICT (sha256) DO UPDATE SET
       kind = excluded.kind, folder = excluded.folder, file = excluded.file, bytes = excluded.bytes,
       source = excluded.source, url = excluded.url`,
  );
  return {
    all: () => every.all().map((row): HelperOrigin => RowSchema.parse(row)),
    put: (origin) => {
      writeOrThrow(
        () => {
          upsert.run({ ...origin });
        },
        `The origin of ${origin.file} could not be saved`,
        { sha256: origin.sha256 },
      );
    },
    remove: (sha256) => {
      writeOrThrow(
        () => {
          drop.run(sha256);
        },
        'An origin could not be removed',
        { sha256 },
      );
    },
  };
};
