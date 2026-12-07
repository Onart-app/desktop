import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { makeSqliteSessionTraces } from './session-traces.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-29T12:00:00.000Z') };
const SESSION = 'wsp_aaaaaaaaaa';
const MARKER = 'marker-prompt-7f3c9e';

let dir: string;
let file: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-session-traces-'));
  file = join(dir, 'studio.db');
  database = openStudioDatabase({ file, clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** Every byte the database keeps on disk: the file and its write-ahead log. */
const bytesOnDisk = (): string =>
  ['', '-wal']
    .map((suffix) => {
      try {
        return readFileSync(`${file}${suffix}`).toString('latin1');
      } catch {
        return ''; // no log file: nothing in it
      }
    })
    .join('');

describe('the anonymous session’s traces in the database', () => {
  it('forgets the session’s events and, after the checkpoint, leaves no copy of them in the file or the log', async () => {
    const insert = database.db.prepare(
      "INSERT INTO events (type, at, data, workspace_id) VALUES ('job.updated', ?, ?, ?)",
    );
    insert.run(clock.now().toISOString(), JSON.stringify({ prompt: MARKER }), SESSION);
    insert.run(clock.now().toISOString(), JSON.stringify({ prompt: 'kept' }), null);
    const traces = makeSqliteSessionTraces(database.db);

    expect(traces.forgetEvents(SESSION)).toBe(1);
    await traces.checkpoint();

    expect(bytesOnDisk()).not.toContain(MARKER);
    expect(bytesOnDisk()).toContain('kept');
  });

  it('retries a checkpoint a reader keeps busy, reports it when it stays busy, and succeeds once the reader ends', async () => {
    database.db.exec("INSERT INTO studio_meta (key, value) VALUES ('a', 'b')");
    const reader = new DatabaseSync(file);
    try {
      reader.exec('BEGIN');
      reader.prepare('SELECT COUNT(*) FROM studio_meta').get();
      const traces = makeSqliteSessionTraces(database.db, { retryMs: 0 });

      await expect(traces.checkpoint()).rejects.toMatchObject({ code: 'INTERNAL' });
      reader.exec('COMMIT');
      await expect(traces.checkpoint()).resolves.toBeUndefined();
    } finally {
      reader.close();
    }
  });
});
