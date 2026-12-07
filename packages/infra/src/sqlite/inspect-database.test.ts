import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { inspectStudioDatabase } from './inspect-database.ts';
import { openStudioDatabase } from './open-database.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-18T12:00:00.000Z') };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-inspect-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A migrated database with `projects` projects and the given frame statuses. */
const studioDb = (file: string, projects: number, frameStatuses: readonly string[]): void => {
  const studio = openStudioDatabase({ file, clock });
  const { db } = studio;
  for (let index = 0; index < projects; index += 1) {
    db.prepare(
      "INSERT INTO projects (id, slug, name, output_root, default_model, created_at, workspace_id) VALUES (?, ?, ?, ?, NULL, ?, 'wsp_0000000000')",
    ).run(
      `prj_${String(index).padStart(10, '0')}`,
      `p${String(index)}`,
      `P${String(index)}`,
      'E:\\x',
      'now',
    );
  }
  db.exec('PRAGMA foreign_keys = OFF');
  frameStatuses.forEach((status, index) => {
    db.prepare(
      'INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      `frm_${String(index).padStart(10, '0')}`,
      'k',
      'prj_0000000000',
      'thr',
      'trn',
      'job',
      status,
      `f${String(index)}`,
      '{}',
      'now',
    );
  });
  studio.close();
};

describe('inspectStudioDatabase', () => {
  it('counts the projects and the frames that are not in the trash', () => {
    const file = join(dir, 'studio.db');
    studioDb(file, 3, ['active', 'active', 'trashed']);
    expect(inspectStudioDatabase(file)).toEqual({ kind: 'ok', projects: 3, frames: 2 });
  });

  it('changes nothing: no file is added, none is touched', () => {
    const file = join(dir, 'studio.db');
    studioDb(file, 1, ['active']);
    const names = readdirSync(dir).sort();
    const bytes = readFileSync(file);
    expect(inspectStudioDatabase(file).kind).toBe('ok');
    expect(readdirSync(dir).sort()).toEqual(names);
    expect(readFileSync(file).equals(bytes)).toBe(true);
  });

  it('says newer for a migration this build does not know', () => {
    const file = join(dir, 'studio.db');
    studioDb(file, 1, []);
    const db = new DatabaseSync(file);
    db.exec(
      "INSERT INTO schema_version (version, name, applied_at) VALUES (99, '099-from-the-future', 'now')",
    );
    db.close();
    expect(inspectStudioDatabase(file)).toEqual({ kind: 'newer' });
  });

  it('says unreadable for a file that is not a database, and never creates a missing one', () => {
    const junk = join(dir, 'junk.db');
    writeFileSync(junk, 'this is not sqlite at all, only some text');
    expect(inspectStudioDatabase(junk).kind).toBe('unreadable');
    expect(inspectStudioDatabase(join(dir, 'absent.db')).kind).toBe('unreadable');
  });
});
