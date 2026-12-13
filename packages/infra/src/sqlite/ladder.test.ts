import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteAgentCalls } from './agent-call-store.ts';
import { makeSqliteAssets } from './asset-repository.ts';
import { makeSqliteBoard } from './board-repository.ts';
import { makeSqliteCollections } from './collection-repository.ts';
import { makeSqliteFrames } from './frame-repository.ts';
import { makeSqliteHelperOrigins } from './helper-origin-store.ts';
import { makeSqliteJobs } from './job-repository.ts';
import { makeSqlitePresets, makeSqliteProfiles } from './library-repositories.ts';
import { applyMigrations, readMigrations } from './migrate.ts';
import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { SHIPPED_MIGRATIONS, shippedFrom } from './shipped-migrations.ts';
import { makeSqliteSpend } from './spend-store.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteTurns } from './turn-repository.ts';
import { makeSqliteWorkspaces } from './workspace-repository.ts';

import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-12-12T10:00:00.000Z') };

const LADDER_DIR = fileURLToPath(new URL('./ladder/', import.meta.url));

/** The fixtures in order: `NNN-vX.Y.Z.sql`, the schema number and the release that first held it. */
const fixtures = readdirSync(LADDER_DIR)
  .filter((file) => file.endsWith('.sql'))
  .sort()
  .map((file) => ({ file, schema: Number(file.slice(0, 3)), release: file.slice(4, -4) }));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-ladder-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A database file of a studio as the release of `fixtures[last]` left it: the fixtures up to it, each on the one before. */
const studioOf = (last: number): string => {
  const file = join(dir, 'studio.db');
  const db = new DatabaseSync(file);
  for (const fixture of fixtures.slice(0, last + 1)) {
    db.exec(readFileSync(join(LADDER_DIR, fixture.file), 'utf8'));
  }
  db.close();
  return file;
};

/** What the database's schema holds: every table, index and trigger with its text (a rebuilt table's quoted name, unquoted). */
const schemaOf = (file: string): Record<string, string> => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return Object.fromEntries(
      db
        .prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name")
        .all()
        .map((row): [string, string] => [String(row.name), String(row.sql).replaceAll('"', '')]),
    );
  } finally {
    db.close();
  }
};

describe('the released schemas', () => {
  it('have a fixture each, up to the schema before the newest migration', () => {
    expect(fixtures.length).toBeGreaterThan(0);
    expect(fixtures.map((fixture) => fixture.schema)).toEqual(
      fixtures.map((_, index) => (fixtures[0]?.schema ?? 0) + index),
    );
    expect(fixtures.at(-1)?.schema).toBeGreaterThanOrEqual(SHIPPED_MIGRATIONS.length - 1);
  });

  for (const [index, fixture] of fixtures.entries()) {
    it(`of ${fixture.release} (schema ${String(fixture.schema)}) migrate to the current one and read back whole`, () => {
      const file = studioOf(index);

      const made = new DatabaseSync(join(dir, 'made.db'));
      applyMigrations(made, readMigrations(STUDIO_MIGRATIONS_DIR).slice(0, fixture.schema), clock);
      made.close();
      expect(schemaOf(file)).toEqual(schemaOf(join(dir, 'made.db')));

      const opened = openStudioDatabase({ file, clock });
      try {
        expect(opened.applied).toEqual(shippedFrom(SHIPPED_MIGRATIONS[fixture.schema] ?? ''));
        expect(opened.db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        expect(readdirSync(join(dir, 'backups'))[0]).toMatch(
          new RegExp(`^studio-${String(fixture.schema)}-`),
        );
        readBack(opened.db, fixture.schema);
      } finally {
        opened.close();
      }
    });
  }
});

/** Reads every kind of row the first release's studio held through the repositories, and what the later releases wrote. */
const readBack = (db: DatabaseSync, schema: number): void => {
  const workspaces = makeSqliteWorkspaces(db).list();
  expect(workspaces.map((one) => one.name).sort()).toEqual(['Client work', 'Main']);

  const projects = makeSqliteProjects(db).list();
  expect(projects.map((one) => one.slug).sort()).toEqual(['fern', 'harbour']);
  expect(makeSqliteThreads(db).findBySlug('prj_aaaaaaaaaa', 'red-scarf')?.id).toBe(
    'thr_aaaaaaaaaa',
  );

  // the user's author value is `user` after migration 034, in the turn, the job and the frame's own record
  const turns = makeSqliteTurns(db).listByThread('thr_aaaaaaaaaa');
  expect(turns.map((one) => one.author)).toEqual(['user', 'agent:scout']);
  expect(makeSqliteTurns(db).listByThread('thr_bbbbbbbbbb')).toHaveLength(schema >= 34 ? 1 : 0);
  const frames = makeSqliteFrames(db);
  expect(frames.findById('frm_0000000001')).toMatchObject({ status: 'active', vote: 'like' });
  expect(frames.findById('frm_0000000002')).toMatchObject({ status: 'trashed' });
  expect(makeSqliteJobs(db).findById('job_aaaaaaaaaa')).toMatchObject({
    state: 'done',
    author: 'user',
  });

  expect(makeSqliteAssets(db).listByProject('prj_aaaaaaaaaa')).toHaveLength(1);
  expect(makeSqliteProfiles(db).list()).toHaveLength(1);
  expect(
    makeSqlitePresets(db, clock)
      .list('style', 'prj_aaaaaaaaaa')
      .map((one) => one.name),
  ).toContain('Soft light');
  expect(
    makeSqliteCollections(db)
      .list()
      .map((one) => one.count),
  ).toEqual([1]);
  expect(
    makeSqliteBoard(db)
      .notes('wsp_0000000000')
      .map((one) => one.author),
  ).toEqual(['user']);
  expect(makeSqliteAgentCalls(db).list({ limit: 10 })).toHaveLength(1);

  const spend = makeSqliteSpend(db).between('2026-01-01', '2027-01-01');
  expect(spend.map((one) => one.kind ?? 'image').sort()).toEqual(
    schema >= 35 ? ['assistant', 'image'] : ['image'],
  );

  const helpers = makeSqliteHelperOrigins(db).all();
  expect(helpers.map((one) => one.kind).sort()).toEqual(
    schema >= 33 ? ['cutout', 'restorer', 'upscaler'] : ['restorer', 'upscaler'],
  );
};
