import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { Clock, LoraTriggerStore } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const RowSchema = z.object({ name: z.string(), words: z.string() });
const WordsSchema = z.array(z.string());

/** core's `LoraTriggerStore` over the `lora_trigger_words` table (migration 005). */
export const makeSqliteLoraTriggers = (db: DatabaseSync, clock: Clock): LoraTriggerStore => {
  const all = db.prepare('SELECT name, words FROM lora_trigger_words');
  const upsert = db.prepare(
    `INSERT INTO lora_trigger_words (name, words, updated_at) VALUES (:name, :words, :at)
     ON CONFLICT (name) DO UPDATE SET words = excluded.words, updated_at = excluded.updated_at`,
  );
  const remove = db.prepare('DELETE FROM lora_trigger_words WHERE name = ?');
  return {
    all: () =>
      new Map(
        all.all().map((row) => {
          const parsed = RowSchema.parse(row);
          return [parsed.name, WordsSchema.parse(JSON.parse(parsed.words))] as const;
        }),
      ),
    set: (name, words) => {
      writeOrThrow(
        () => {
          upsert.run({
            name,
            words: JSON.stringify(words),
            at: clock.now().toISOString(),
          });
        },
        `Trigger words of ${name} could not be saved`,
        { name },
      );
    },
    clear: (name) => {
      writeOrThrow(
        () => {
          remove.run(name);
        },
        `Trigger words of ${name} could not be removed`,
        { name },
      );
    },
  };
};
