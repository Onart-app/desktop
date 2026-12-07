import { DatabaseSync } from 'node:sqlite';

import { describe, expect, it } from 'vitest';

import { inTransaction } from './transaction.ts';

describe('inTransaction', () => {
  it('rolls back a failed work and throws its own error, even when SQLite already rolled back by itself', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (n INTEGER)');
    const disk = new Error('database or disk is full');

    expect(() =>
      inTransaction(db, () => {
        db.exec('INSERT INTO t VALUES (1)');
        db.exec('ROLLBACK'); // what SQLite does itself on SQLITE_FULL or an I/O error
        throw disk;
      }),
    ).toThrow(disk);

    expect(db.prepare('SELECT count(*) AS n FROM t').get()).toEqual({ n: 0 });
  });

  it('rolls back an ordinary failure and words it with the failure message', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE t (n INTEGER)');

    expect(() =>
      inTransaction(
        db,
        () => {
          db.exec('INSERT INTO t VALUES (1)');
          throw new Error('boom');
        },
        'Cannot save',
      ),
    ).toThrow('Cannot save; nothing was changed: boom');

    expect(db.prepare('SELECT count(*) AS n FROM t').get()).toEqual({ n: 0 });
  });
});
