import { z } from 'zod';

import type { StudioMeta } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const ValueRowSchema = z.object({ value: z.string() });

/** core's `StudioMeta` over the `studio_meta` key-value table of the studio database. */
export const makeSqliteStudioMeta = (db: DatabaseSync): StudioMeta => {
  const read = db.prepare('SELECT value FROM studio_meta WHERE key = ?');
  const write = db.prepare(
    'INSERT INTO studio_meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  );
  const remove = db.prepare('DELETE FROM studio_meta WHERE key = ?');
  return {
    read: (key) => {
      const row = read.get(key);
      return row === undefined ? undefined : ValueRowSchema.parse(row).value;
    },
    write: (key, value) => {
      write.run(key, value);
    },
    remove: (key) => {
      remove.run(key);
    },
  };
};
