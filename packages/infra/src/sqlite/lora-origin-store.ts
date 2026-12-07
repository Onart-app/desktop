import { CARD_README_MAX } from '@onart/core';
import { HfRepoIdSchema, Sha256Schema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { LoraCard, LoraOrigin, LoraOriginStore } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const RowSchema = z.object({
  sha256: Sha256Schema,
  repo: HfRepoIdSchema,
  revision: z.string(),
  path: z.string(),
  label: z.string(),
  trigger_words: z.string(),
  trigger_source: z.enum(['card', 'readme', 'examples']).nullable(),
  license: z.string().nullable(),
  nsfw: z.union([z.literal(0), z.literal(1)]),
  kind: z.enum(['image', 'edit']),
  downloaded_at: z.number(),
});

const WordsSchema = z.array(z.string());

const CardRowSchema = z.object({ readme: z.string(), examples: z.string() });

const originOf = (raw: unknown): LoraOrigin => {
  const row = RowSchema.parse(raw);
  return {
    sha256: row.sha256,
    repo: row.repo,
    revision: row.revision,
    path: row.path,
    label: row.label,
    triggerWords: WordsSchema.parse(JSON.parse(row.trigger_words)),
    triggerSource: row.trigger_source,
    ...(row.license === null ? {} : { license: row.license }),
    nsfw: row.nsfw === 1,
    kind: row.kind,
    downloadedAt: row.downloaded_at,
  };
};

/**
 * core's `LoraOriginStore` over the `lora_origins` table (migration 009; the card's README and examples are columns of
 * migration 011), keyed by the file's sha256. `get` and `all` leave the card columns out of their reads.
 */
export const makeSqliteLoraOrigins = (db: DatabaseSync): LoraOriginStore => {
  const columns =
    'sha256, repo, revision, path, label, trigger_words, trigger_source, license, nsfw, kind, downloaded_at';
  const one = db.prepare(`SELECT ${columns} FROM lora_origins WHERE sha256 = ?`);
  const every = db.prepare(`SELECT ${columns} FROM lora_origins ORDER BY downloaded_at, sha256`);
  const cardOf = db.prepare('SELECT readme, examples FROM lora_origins WHERE sha256 = ?');
  const drop = db.prepare('DELETE FROM lora_origins WHERE sha256 = ?');
  const upsert = db.prepare(
    `INSERT INTO lora_origins
       (sha256, repo, revision, path, label, trigger_words, trigger_source, license, nsfw, kind, downloaded_at,
        readme, examples)
     VALUES
       (:sha256, :repo, :revision, :path, :label, :words, :source, :license, :nsfw, :kind, :at,
        :readme, :examples)
     ON CONFLICT (sha256) DO UPDATE SET
       repo = excluded.repo, revision = excluded.revision, path = excluded.path, label = excluded.label,
       trigger_words = excluded.trigger_words, trigger_source = excluded.trigger_source,
       license = excluded.license, nsfw = excluded.nsfw, kind = excluded.kind,
       downloaded_at = excluded.downloaded_at, readme = excluded.readme, examples = excluded.examples`,
  );
  return {
    get: (sha256) => {
      const row = one.get(sha256);
      return row === undefined ? undefined : originOf(row);
    },
    all: () => every.all().map(originOf),
    remove: (sha256) => {
      writeOrThrow(
        () => {
          drop.run(sha256);
        },
        'An origin could not be removed',
        { sha256 },
      );
    },
    card: (sha256) => {
      const raw = cardOf.get(sha256);
      if (raw === undefined) {
        return undefined;
      }
      const row = CardRowSchema.parse(raw);
      return row.readme === ''
        ? undefined
        : ({
            readme: row.readme,
            examples: WordsSchema.parse(JSON.parse(row.examples)),
          } satisfies LoraCard);
    },
    put: (origin) => {
      writeOrThrow(
        () => {
          upsert.run({
            sha256: origin.sha256,
            repo: origin.repo,
            revision: origin.revision,
            path: origin.path,
            label: origin.label,
            words: JSON.stringify(origin.triggerWords),
            source: origin.triggerSource,
            license: origin.license ?? null,
            nsfw: origin.nsfw ? 1 : 0,
            kind: origin.kind,
            at: origin.downloadedAt,
            readme: origin.card?.readme.slice(0, CARD_README_MAX) ?? '',
            examples: JSON.stringify(origin.card?.examples ?? []),
          });
        },
        `The origin of ${origin.repo} could not be saved`,
        { sha256: origin.sha256 },
      );
    },
  };
};
