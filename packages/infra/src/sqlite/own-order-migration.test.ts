import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase, STUDIO_MIGRATIONS_DIR } from './open-database.ts';
import { shippedFrom } from './shipped-migrations.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-29T12:00:00.000Z') };
const AT = '2026-10-01T10:00:00.000Z';
const SECOND = 'wsp_secondsecond';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-own-order-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The shipped migrations before `own-order` (018), copied to a folder of their own: the schema the user's studio has now. */
const olderMigrations = (): string => {
  const target = join(dir, 'older');
  mkdirSync(target);
  for (const file of readdirSync(STUDIO_MIGRATIONS_DIR)) {
    if (file < '018') {
      copyFileSync(join(STUDIO_MIGRATIONS_DIR, file), join(target, file));
    }
  }
  return target;
};

interface ProjectRow {
  id: string;
  workspace: string;
  created: string;
  pinned?: string;
  /** The time of its newest turn, when it has any. */
  turn?: string;
}

/** Today's panel order (before the user's own order): the pinned by pin time then id, the rest by activity, creation, id. */
const todaysOrder = (rows: readonly ProjectRow[], workspace: string): string[] => {
  const mine = rows.filter((row) => row.workspace === workspace);
  const activity = (row: ProjectRow): string =>
    row.turn !== undefined && row.turn > row.created ? row.turn : row.created;
  const pinned = mine
    .filter((row) => row.pinned !== undefined)
    .toSorted((a, b) => (a.pinned ?? '').localeCompare(b.pinned ?? '') || a.id.localeCompare(b.id));
  const rest = mine
    .filter((row) => row.pinned === undefined)
    .toSorted(
      (a, b) =>
        activity(b).localeCompare(activity(a)) ||
        b.created.localeCompare(a.created) ||
        a.id.localeCompare(b.id),
    );
  return [...pinned, ...rest].map((row) => row.id);
};

/** Every tie case of the backfill: equal pin times, equal activity and creation times, a turn older than its project. */
const PROJECTS: ProjectRow[] = [
  {
    id: 'prj_pinbbbbbbb',
    workspace: MAIN_WORKSPACE_ID,
    created: AT,
    pinned: '2026-10-05T00:00:00.000Z',
  },
  {
    id: 'prj_pinaaaaaaa',
    workspace: MAIN_WORKSPACE_ID,
    created: AT,
    pinned: '2026-10-05T00:00:00.000Z',
  },
  {
    id: 'prj_pinearly00',
    workspace: MAIN_WORKSPACE_ID,
    created: AT,
    pinned: '2026-10-02T00:00:00.000Z',
  },
  {
    id: 'prj_hot0000000',
    workspace: MAIN_WORKSPACE_ID,
    created: AT,
    turn: '2026-10-18T00:00:00.000Z',
  },
  { id: 'prj_tienew0000', workspace: MAIN_WORKSPACE_ID, created: '2026-10-03T00:00:00.000Z' },
  { id: 'prj_tieeeeeeee', workspace: MAIN_WORKSPACE_ID, created: AT },
  { id: 'prj_tiecccccc0', workspace: MAIN_WORKSPACE_ID, created: AT },
  {
    id: 'prj_tieolderturn',
    workspace: MAIN_WORKSPACE_ID,
    created: AT,
    turn: '2026-09-01T00:00:00.000Z',
  },
  { id: 'prj_secpinned00', workspace: SECOND, created: AT, pinned: '2026-10-07T00:00:00.000Z' },
  { id: 'prj_secrest0000', workspace: SECOND, created: AT },
  { id: 'prj_secrecent00', workspace: SECOND, created: AT, turn: '2026-10-12T00:00:00.000Z' },
];

/** Frames of two projects; the third, written in the first project, was moved to the second (it kept its row id). */
const populate = (older: StudioDatabase): void => {
  const run = (sql: string): void => {
    older.db.exec(sql);
  };
  run(
    `INSERT INTO workspaces (id, name, kind, position, created_at) VALUES ('${SECOND}', 'Робота', 'normal', 1, '${AT}')`,
  );
  PROJECTS.forEach((row, index) => {
    const slug = `p${String(index)}`;
    run(`INSERT INTO projects (id, slug, name, output_root, created_at, pinned_at, workspace_id)
         VALUES ('${row.id}', '${slug}', '${slug}', 'E:\\${slug}', '${row.created}', ${row.pinned === undefined ? 'NULL' : `'${row.pinned}'`}, '${row.workspace}')`);
    run(
      `INSERT INTO threads (id, project_id, slug, created_at) VALUES ('thr_${slug}', '${row.id}', 'main', '${AT}')`,
    );
    if (row.turn !== undefined) {
      run(`INSERT INTO turns (id, project_id, thread_id, author, kind, job_ids, created_at)
           VALUES ('trn_${slug}', '${row.id}', 'thr_${slug}', 'lead', 'generate', '[]', '${row.turn}')`);
    }
  });
  const frame = (n: number, project: string, status: string): void => {
    run(`INSERT INTO turns (id, project_id, thread_id, author, kind, job_ids, created_at)
         VALUES ('trn_f${String(n)}', '${project}', 'thr_p${String(PROJECTS.findIndex((row) => row.id === project))}', 'lead', 'import', '[]', '${AT}')`);
    run(`INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, base_name, data, created_at)
         VALUES ('frm_000000000${String(n)}', 'k${String(n)}', '${project}', 'thr_p${String(PROJECTS.findIndex((row) => row.id === project))}', 'trn_f${String(n)}', '', '${status}', 'n${String(n)}', '{}', '${AT}')`);
  };
  frame(1, 'prj_hot0000000', 'active');
  frame(2, 'prj_hot0000000', 'trashed');
  frame(3, 'prj_hot0000000', 'active');
  frame(4, 'prj_pinaaaaaaa', 'active');
  frame(5, 'prj_hot0000000', 'active');
  // frame 3 moved to another project: `relocate` kept its row id, so it sits among the newer frames there
  run(
    `UPDATE frames SET project_id = 'prj_pinaaaaaaa', thread_id = 'thr_p1', turn_id = 'trn_f4' WHERE id = 'frm_0000000003'`,
  );
  frame(6, 'prj_pinaaaaaaa', 'active');
};

const frameOrder = (db: StudioDatabase['db'], project: string, order: string): string[] =>
  db
    .prepare(`SELECT id FROM frames WHERE project_id = ? AND status = 'active' ORDER BY ${order}`)
    .all(project)
    .map((row) => String(row.id));

const projectOrder = (db: StudioDatabase['db'], workspace: string): string[] =>
  db
    .prepare(
      'SELECT id FROM projects WHERE workspace_id = ? ORDER BY pinned_at IS NULL, position DESC, id',
    )
    .all(workspace)
    .map((row) => String(row.id));

describe('migration 018-own-order', () => {
  it('reads every project’s frames and every workspace’s projects in the same order as before', () => {
    const file = join(dir, 'studio.db');
    const older = openStudioDatabase({ file, clock, migrationsDir: olderMigrations() });
    populate(older);
    const framesBefore = ['prj_hot0000000', 'prj_pinaaaaaaa'].map((project) =>
      frameOrder(older.db, project, 'rowid DESC'),
    );
    older.close();
    // the replica of today’s rule agrees with the hand-written tie cases
    expect(todaysOrder(PROJECTS, MAIN_WORKSPACE_ID)).toEqual([
      'prj_pinearly00',
      'prj_pinaaaaaaa',
      'prj_pinbbbbbbb',
      'prj_hot0000000',
      'prj_tienew0000',
      'prj_tiecccccc0',
      'prj_tieeeeeeee',
      'prj_tieolderturn',
    ]);

    const upgraded = openStudioDatabase({ file, clock });

    expect(upgraded.applied).toEqual(shippedFrom('018-own-order'));
    for (const workspace of [MAIN_WORKSPACE_ID, SECOND]) {
      expect(projectOrder(upgraded.db, workspace)).toEqual(todaysOrder(PROJECTS, workspace));
    }
    expect(
      ['prj_hot0000000', 'prj_pinaaaaaaa'].map((project) =>
        frameOrder(upgraded.db, project, 'position DESC, rowid DESC'),
      ),
    ).toEqual(framesBefore);
    // the relocated frame sits by its old row id among the newer frames of its new project
    expect(framesBefore[1]).toEqual(['frm_0000000006', 'frm_0000000004', 'frm_0000000003']);
    // positions of a workspace are 1..n, the first of the panel the highest
    expect(
      upgraded.db
        .prepare('SELECT position FROM projects WHERE workspace_id = ? ORDER BY position')
        .all(SECOND)
        .map((row) => row.position),
    ).toEqual([1, 2, 3]);
    upgraded.close();
  });

  it('is a no-op on the next open', () => {
    const file = join(dir, 'studio.db');
    openStudioDatabase({ file, clock }).close();
    const again = openStudioDatabase({ file, clock });
    expect(again.applied).toEqual([]);
    again.close();
  });
});
