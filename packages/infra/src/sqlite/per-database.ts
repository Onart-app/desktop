import type { DatabaseSync } from 'node:sqlite';

/**
 * Memoizes `make` per database handle: what a caller prepares over a database (statements, lookups) is made once for each
 * database it meets. The anonymous session's database is a new handle at each session, so a caller that reaches it
 * through a getter cannot prepare its statements once at construction.
 */
export const perDatabase = <T>(make: (db: DatabaseSync) => T): ((db: DatabaseSync) => T) => {
  const made = new WeakMap<DatabaseSync, T>();
  return (db) => {
    const known = made.get(db);
    if (known !== undefined) {
      return known;
    }
    const fresh = make(db);
    made.set(db, fresh);
    return fresh;
  };
};
