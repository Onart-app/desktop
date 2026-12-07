/**
 * A gallery file's rows go into the database table by table inside one transaction with foreign keys on, so a table must come after
 * every gallery table its rows point at (a job names its frame, a collection's frame its collection). Read from the real schema, so a
 * table or a key a migration adds later cannot put an import out of order unseen.
 */
import { GALLERY_TABLES } from '@onart/core';
import { describe, expect, it } from 'vitest';

import { systemClock } from '../clock/system-clock.ts';
import { MEMORY_DATABASE, openStudioDatabase } from '../sqlite/open-database.ts';

describe('the order of the gallery tables', () => {
  it('puts every table after the gallery tables its foreign keys name', () => {
    const database = openStudioDatabase({ file: MEMORY_DATABASE, clock: systemClock });
    try {
      const late: string[] = [];
      GALLERY_TABLES.forEach((table, index) => {
        const parents = database.db.prepare(`PRAGMA foreign_key_list(${table})`).all() as {
          table: string;
        }[];
        for (const { table: parent } of parents) {
          const at = (GALLERY_TABLES as readonly string[]).indexOf(parent);
          if (at > index) {
            late.push(`${table} comes before ${parent}`);
          }
        }
      });
      expect(late).toEqual([]);
    } finally {
      database.close();
    }
  });
});
