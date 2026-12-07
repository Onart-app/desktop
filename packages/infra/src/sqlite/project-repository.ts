import { AppError, pathPairFromWindows, ProjectIdSchema, ProjectSchema } from '@onart/contracts';
import { projectNotFound, tombstoneSlug } from '@onart/core';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';
import { inTransaction } from './transaction.ts';

import type { ProjectRepository } from '@onart/core';
import type { Project, ProjectId } from '@onart/contracts';
import type { DatabaseSync, StatementSync } from 'node:sqlite';

const ProjectRowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  output_root: z.string(),
  default_model: z.string().nullable(),
  created_at: z.string(),
  pinned_at: z.string().nullable(),
  workspace_id: z.string(),
});

/** What a tombstone's listing adds to the project's columns: its trashed frames and when it was deleted. */
const TombstoneCountsSchema = z
  .object({ trashed: z.number(), deleted_at: z.string() })
  .transform(({ trashed, deleted_at }) => ({ trashed, deletedAt: deleted_at }));

const PlaceRowSchema = z.object({ id: ProjectIdSchema, position: z.number() });

/** What a new project is inserted with: a new project is never pinned (the column defaults to NULL). */
const COLUMNS = 'id, slug, name, output_root, default_model, created_at, workspace_id';
/** What a read selects: the insert's columns and the pin. */
const SELECT_COLUMNS = `${COLUMNS}, pinned_at`;

/** A row as a `Project`, checked against the contract on read. */
const toProject = (row: unknown): Project => {
  const parsed = ProjectRowSchema.parse(row);
  return ProjectSchema.parse({
    id: parsed.id,
    slug: parsed.slug,
    name: parsed.name,
    workspaceId: parsed.workspace_id,
    outputRoot: pathPairFromWindows(parsed.output_root),
    ...(parsed.default_model === null ? {} : { defaultModel: parsed.default_model }),
    createdAt: parsed.created_at,
    ...(parsed.pinned_at === null ? {} : { pinnedAt: parsed.pinned_at }),
  });
};

/** A tombstone's row as a `Project`: its reserved slug (`~deleted-<id>`) is no slug the contract takes, so it is kept as stored. */
const toTombstone = (row: unknown): Project => {
  const parsed = ProjectRowSchema.parse(row);
  return { ...toProject({ ...parsed, slug: 'deleted' }), slug: parsed.slug };
};

/**
 * What the board holds of a project that ends (`:id`): the places of its cards, its notes freed onto the board at their absolute
 * place when the section had been moved (a note's text is never lost; the use case that deletes a project frees them at the exact
 * place before this runs), and its section's place.
 */
const BOARD_LEAVES = [
  'DELETE FROM board_cards WHERE card_id IN (SELECT COALESCE(card_id, id) FROM frames WHERE project_id = :id AND is_main = 1)',
  `UPDATE board_notes SET project_id = NULL,
       x = x + COALESCE((SELECT s.x FROM board_sections s WHERE s.project_id = :id), 0),
       y = y + COALESCE((SELECT s.y FROM board_sections s WHERE s.project_id = :id), 0)
     WHERE project_id = :id`,
  'DELETE FROM board_sections WHERE project_id = :id',
] as const;

/**
 * The tables that hold a project's rows, in foreign-key order: each statement deletes the rows of one table that
 * belong to the project (`:id` is the project id). A frame moved in from another project is still named by its job
 * and its pick entries there: the job keeps its row and forgets the frame, the entries go with the frame. A frame moved
 * out of the project (a workspace delete's) keeps its entries, as `bury` leaves them: they follow it to its own thread
 * before the project's threads go.
 */
const REMOVE_STATEMENTS = [
  ...BOARD_LEAVES,
  'UPDATE jobs SET frame_id = NULL WHERE frame_id IN (SELECT id FROM frames WHERE project_id = :id)',
  'DELETE FROM pick_journal WHERE frame_id IN (SELECT id FROM frames WHERE project_id = :id)',
  `UPDATE pick_journal SET thread_id = (SELECT thread_id FROM frames WHERE frames.id = pick_journal.frame_id)
     WHERE thread_id IN (SELECT id FROM threads WHERE project_id = :id)
       AND frame_id IN (SELECT id FROM frames WHERE project_id <> :id)`,
  'DELETE FROM pick_journal WHERE thread_id IN (SELECT id FROM threads WHERE project_id = :id)',
  'DELETE FROM jobs WHERE project_id = :id',
  'DELETE FROM collection_frames WHERE frame_id IN (SELECT id FROM frames WHERE project_id = :id)',
  'DELETE FROM frames WHERE project_id = :id',
  'DELETE FROM assets WHERE project_id = :id',
  'DELETE FROM turns WHERE project_id = :id',
  'DELETE FROM threads WHERE project_id = :id',
  'DELETE FROM presets WHERE project_id = :id',
  'DELETE FROM projects WHERE id = :id',
] as const;

/** The trashed frames a tombstone keeps. */
const KEPT = "SELECT id FROM frames WHERE project_id = :id AND status = 'trashed'";

/**
 * The tombstone path of a deletion, in foreign-key order: the active and purged frames go with their
 * journal rows and the jobs' references to them, the project's jobs but those of its trashed frames, its assets and the
 * turns neither a trashed frame nor a kept job names, its saved texts; the row is marked (`:at`, `:slug`). Threads stay (the kept
 * frames and their journal rows name them).
 */
const BURY_STATEMENTS = [
  ...BOARD_LEAVES,
  `UPDATE jobs SET frame_id = NULL WHERE frame_id IN (SELECT id FROM frames WHERE project_id = :id AND id NOT IN (${KEPT}))`,
  `DELETE FROM pick_journal WHERE frame_id IN (SELECT id FROM frames WHERE project_id = :id AND id NOT IN (${KEPT}))`,
  `DELETE FROM jobs WHERE project_id = :id AND (frame_id IS NULL OR frame_id NOT IN (${KEPT}))`,
  `DELETE FROM collection_frames WHERE frame_id IN (SELECT id FROM frames WHERE project_id = :id AND status <> 'trashed')`,
  `DELETE FROM frames WHERE project_id = :id AND status <> 'trashed'`,
  'DELETE FROM assets WHERE project_id = :id',
  `DELETE FROM turns WHERE project_id = :id
     AND id NOT IN (SELECT turn_id FROM frames WHERE project_id = :id)
     AND id NOT IN (SELECT turn_id FROM jobs WHERE project_id = :id)`,
  'DELETE FROM presets WHERE project_id = :id',
  'UPDATE projects SET deleted_at = :at, slug = :slug WHERE id = :id',
] as const;

/** The soft burial of a project sent to the trash: the row is marked and keeps the slug it had; every other row stays. */
const SOFT_BURY_SQL =
  'UPDATE projects SET deleted_at = :at, soft_slug = slug, slug = :slug WHERE id = :id AND deleted_at IS NULL';

/** Brings a soft tombstone back: live again under `:slug`, in the place it kept. */
const UNBURY_SQL =
  'UPDATE projects SET deleted_at = NULL, soft_slug = NULL, slug = :slug WHERE id = :id AND soft_slug IS NOT NULL';

/** Runs `statements` for the project in one transaction: all of its rows change or none do. */
const runAll = (
  db: DatabaseSync,
  statements: readonly StatementSync[],
  params: Record<string, string>,
  id: ProjectId,
): void => {
  try {
    inTransaction(db, () => {
      for (const statement of statements) {
        statement.run(params);
      }
    });
  } catch (error) {
    throw new AppError(
      'INTERNAL',
      `The rows of project ${id} could not be changed; nothing was changed: ${error instanceof Error ? error.message : String(error)}`,
      { details: { id }, cause: error },
    );
  }
};

/** A live project (`deleted_at IS NULL`); a tombstone is read only through `findTombstone` / `listTombstones`. */
const LIVE = 'deleted_at IS NULL';

/**
 * The places a project takes inside a statement: one above the highest of `workspace` (an SQL expression for
 * a workspace id) is first, one below the lowest is last. The one place the rule is written; core's memory fake mirrors it.
 * A tombstone holds no place: it is out of the workspace's panel for good.
 */
const FIRST_IN = (workspace: string): string =>
  `(SELECT COALESCE(MAX(p.position), 0) + 1 FROM projects p WHERE p.workspace_id = ${workspace} AND p.deleted_at IS NULL)`;
const LAST_IN = (workspace: string): string =>
  `(SELECT COALESCE(MIN(p.position), 0) - 1 FROM projects p WHERE p.workspace_id = ${workspace} AND p.deleted_at IS NULL)`;

/** A pin goes last in its workspace, an unpin first. */
const PIN_SQL = `UPDATE projects SET pinned_at = :at, position = CASE WHEN :at IS NULL
  THEN ${FIRST_IN('projects.workspace_id')} ELSE ${LAST_IN('projects.workspace_id')} END WHERE id = :id AND ${LIVE}`;

/** A project that moves to another workspace takes its notes along. */
const MOVE_NOTES_SQL = 'UPDATE board_notes SET workspace_id = :workspaceId WHERE project_id = :id';

/** A move into a workspace puts the project first there. */
const MOVE_SQL = `UPDATE projects SET workspace_id = :workspaceId, position = ${FIRST_IN(':workspaceId')} WHERE id = :id AND ${LIVE}`;

/** Every tombstone of one workspace moves to another in one statement: a tombstone holds no place, so none is taken. */
const MOVE_TOMBSTONES_SQL =
  'UPDATE projects SET workspace_id = :to WHERE workspace_id = :from AND deleted_at IS NOT NULL';

/** The notes of the sections of those tombstones follow them (a trashed project keeps its notes). */
const MOVE_TOMBSTONE_NOTES_SQL =
  'UPDATE board_notes SET workspace_id = :to WHERE workspace_id = :from AND project_id IN (SELECT id FROM projects WHERE workspace_id = :to AND deleted_at IS NOT NULL)';

/** A new project is first in its workspace. */
const INSERT_SQL = `INSERT INTO projects (${COLUMNS}, position) VALUES (:id, :slug, :name, :outputRoot, :defaultModel,
  :createdAt, :workspaceId, ${FIRST_IN(':workspaceId')})`;

/** The reads and writes of the user's own order of projects: every open, live project's place, places written together. */
const makePlaces = (
  db: DatabaseSync,
  closed: ReadonlySet<ProjectId>,
): Pick<ProjectRepository, 'positions' | 'setPositions'> => {
  const places = db.prepare(`SELECT id, position FROM projects WHERE ${LIVE}`);
  const place = db.prepare('UPDATE projects SET position = ? WHERE id = ?');
  return {
    positions: () =>
      new Map(
        places
          .all()
          .map((row) => PlaceRowSchema.parse(row))
          .filter((row) => !closed.has(row.id))
          .map((row) => [row.id, row.position]),
      ),
    setPositions: (written) => {
      inTransaction(db, () => {
        for (const one of written) {
          place.run(one.position, one.id);
        }
      });
    },
  };
};

/**
 * `ProjectRepository.bury`, `softBury`, `findSoftTombstone`, `unbury`, `findTombstone`, `listTombstones` and `moveTombstones`: a tombstone is a project row with `deleted_at` set (a soft one, from the trash, also `soft_slug`); burying one ends its `close`.
 */
const makeTombstones = (
  db: DatabaseSync,
  closed: Set<ProjectId>,
): Pick<
  ProjectRepository,
  | 'bury'
  | 'softBury'
  | 'findSoftTombstone'
  | 'unbury'
  | 'findTombstone'
  | 'listTombstones'
  | 'moveTombstones'
> => {
  const softBury = db.prepare(SOFT_BURY_SQL);
  const unbury = db.prepare(UNBURY_SQL);
  const softById = db.prepare(
    `SELECT ${SELECT_COLUMNS}, soft_slug FROM projects WHERE id = ? AND deleted_at IS NOT NULL AND soft_slug IS NOT NULL`,
  );
  const moveAll = db.prepare(MOVE_TOMBSTONES_SQL);
  const moveTombstoneNotes = db.prepare(MOVE_TOMBSTONE_NOTES_SQL);
  const byId = db.prepare(
    `SELECT ${SELECT_COLUMNS} FROM projects WHERE id = ? AND deleted_at IS NOT NULL`,
  );
  const all = db.prepare(
    `SELECT ${SELECT_COLUMNS}, deleted_at, (SELECT COUNT(*) FROM frames f WHERE f.project_id = projects.id AND f.status = 'trashed') AS trashed
       FROM projects WHERE deleted_at IS NOT NULL ORDER BY created_at, rowid`,
  );
  // the burial passes `:at` and `:slug` to every statement; only the last one names them
  const burials = BURY_STATEMENTS.map((sql) => {
    const statement = db.prepare(sql);
    statement.setAllowUnknownNamedParameters(true);
    return statement;
  });
  return {
    bury: (id, at) => {
      runAll(db, burials, { id, at, slug: tombstoneSlug(id) }, id);
      closed.delete(id);
    },
    softBury: (id, at) => {
      if (Number(softBury.run({ id, at, slug: tombstoneSlug(id) }).changes) === 0) {
        throw projectNotFound(id);
      }
      closed.delete(id);
    },
    findSoftTombstone: (id) => {
      const row = softById.get(id);
      return row === undefined
        ? undefined
        : toProject({ ...row, slug: z.object({ soft_slug: z.string() }).parse(row).soft_slug });
    },
    unbury: (id, slug) => {
      let changes = 0;
      writeOrThrow(
        () => {
          changes = Number(unbury.run({ id, slug }).changes);
        },
        `A project "${slug}" already exists`,
        { slug },
      );
      if (changes === 0) {
        throw projectNotFound(id);
      }
    },
    moveTombstones: (from, to) =>
      inTransaction(db, () => {
        const moved = Number(moveAll.run({ from, to }).changes);
        moveTombstoneNotes.run({ from, to });
        return moved;
      }),
    findTombstone: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toTombstone(row);
    },
    listTombstones: () =>
      all.all().map((row) => ({
        project: toTombstone(row),
        ...TombstoneCountsSchema.parse(row),
      })),
  };
};

/**
 * core's `ProjectRepository` over the `projects` table (migrations 002, 016, 018, 019: the user's own order is `position`,
 * per workspace, higher first). `close` is a set in memory: a closed project is hidden from `list`, `findById` and
 * `findBySlug` (so every writer answers `NOT_FOUND`) until `reopen` or `remove`. A tombstone (`deleted_at` set) is
 * hidden from them for good, and from the places (`positions`, `FIRST_IN`, `LAST_IN`).
 */
export const makeSqliteProjects = (db: DatabaseSync): ProjectRepository => {
  const closed = new Set<ProjectId>();
  const open = (project: Project | undefined): Project | undefined =>
    project === undefined || closed.has(project.id) ? undefined : project;
  const list = db.prepare(
    `SELECT ${SELECT_COLUMNS} FROM projects WHERE ${LIVE} ORDER BY created_at, rowid`,
  );
  const byId = db.prepare(`SELECT ${SELECT_COLUMNS} FROM projects WHERE id = ? AND ${LIVE}`);
  const bySlug = db.prepare(`SELECT ${SELECT_COLUMNS} FROM projects WHERE slug = ? AND ${LIVE}`);
  const insert = db.prepare(INSERT_SQL);
  const rename = db.prepare(`UPDATE projects SET name = ? WHERE id = ? AND ${LIVE}`);
  const pin = db.prepare(PIN_SQL);
  const move = db.prepare(MOVE_SQL);
  const moveNotes = db.prepare(MOVE_NOTES_SQL);
  const removals = REMOVE_STATEMENTS.map((sql) => db.prepare(sql));
  const one = (row: unknown): Project | undefined =>
    row === undefined ? undefined : toProject(row);
  const need = (id: ProjectId): void => {
    if (byId.get(id) === undefined) {
      throw projectNotFound(id);
    }
  };
  return {
    list: () =>
      list
        .all()
        .map(toProject)
        .filter((project) => !closed.has(project.id)),
    ...makePlaces(db, closed),
    findById: (id) => open(one(byId.get(id))),
    findBySlug: (slug) => open(one(bySlug.get(slug))),
    insert: (project) => {
      writeOrThrow(
        () => {
          insert.run({
            id: project.id,
            slug: project.slug,
            name: project.name,
            outputRoot: project.outputRoot.win,
            defaultModel: project.defaultModel ?? null,
            createdAt: project.createdAt,
            workspaceId: project.workspaceId,
          });
        },
        `A project "${project.slug}" already exists`,
        { slug: project.slug },
      );
    },
    rename: (id, name) => {
      if (Number(rename.run(name, id).changes) === 0) {
        throw projectNotFound(id);
      }
    },
    pin: (id, at) => {
      if (Number(pin.run({ at, id }).changes) === 0) {
        throw projectNotFound(id);
      }
    },
    setWorkspace: (id, workspaceId) => {
      inTransaction(db, () => {
        if (Number(move.run({ workspaceId, id }).changes) === 0) {
          throw projectNotFound(id);
        }
        moveNotes.run({ workspaceId, id });
      });
    },
    close: (id) => {
      need(id);
      closed.add(id);
    },
    reopen: (id) => {
      closed.delete(id);
    },
    remove: (id) => {
      runAll(db, removals, { id }, id);
      closed.delete(id);
    },
    ...makeTombstones(db, closed),
  };
};
