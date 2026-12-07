import { HfRepoIdSchema, Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { LlmOrigin, LlmOriginStore } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const RowSchema = z.object({
  sha256: Sha256Schema,
  repo: HfRepoIdSchema,
  revision: z.string(),
  path: z.string(),
  role: z.enum(['model', 'projector']),
  quant: z.string(),
  pair_sha256: Sha256Schema.nullable(),
});

const originOf = (raw: unknown): LlmOrigin => {
  const row = RowSchema.parse(raw);
  return {
    sha256: row.sha256,
    repo: row.repo,
    revision: row.revision,
    path: row.path,
    role: row.role,
    quant: row.quant,
    ...(row.pair_sha256 === null ? {} : { pairSha256: row.pair_sha256 }),
  };
};

/** The origin a row holds, or `undefined` for no row. */
const maybeOrigin = (row: unknown): LlmOrigin | undefined =>
  row === undefined ? undefined : originOf(row);

/**
 * core's `LlmOriginStore` over the `llm_origins` table (migration 010), keyed by the file's sha256. The migration
 * seeds the two files the user placed by hand (Qwen3.5-4B Q6_K and its projector), so `all()` of a fresh database
 * lists those two. `put` replaces the row with the same hash.
 */
export const makeSqliteLlmOrigins = (db: DatabaseSync): LlmOriginStore => {
  const upsert = db.prepare(
    `INSERT INTO llm_origins (sha256, repo, revision, path, role, quant, pair_sha256)
     VALUES (:sha256, :repo, :revision, :path, :role, :quant, :pair)
     ON CONFLICT (sha256) DO UPDATE SET
       repo = excluded.repo, revision = excluded.revision, path = excluded.path, role = excluded.role,
       quant = excluded.quant, pair_sha256 = excluded.pair_sha256`,
  );
  const find = db.prepare('SELECT * FROM llm_origins WHERE sha256 = ?');
  const list = db.prepare('SELECT * FROM llm_origins ORDER BY repo, path, sha256');
  const drop = db.prepare('DELETE FROM llm_origins WHERE sha256 = ?');
  const save = (origin: LlmOrigin): void => {
    upsert.run({
      sha256: origin.sha256,
      repo: origin.repo,
      revision: origin.revision,
      path: origin.path,
      role: origin.role,
      quant: origin.quant,
      pair: origin.pairSha256 ?? null,
    });
  };
  return {
    byHash: (sha256) => maybeOrigin(find.get(sha256)),
    all: () => list.all().map(originOf),
    remove: (sha256) => {
      writeOrThrow(
        () => {
          drop.run(sha256);
        },
        'An origin could not be removed',
        { sha256 },
      );
    },
    put: (origin) => {
      writeOrThrow(
        () => {
          save(origin);
        },
        `The origin of ${origin.repo} could not be saved`,
        {
          sha256: origin.sha256,
        },
      );
    },
  };
};
