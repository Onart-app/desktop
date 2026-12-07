import {
  CardIdSchema,
  FrameIdSchema,
  FrameStatusSchema,
  GroundSchema,
  JobIdSchema,
  JobProgressSchema,
  JobStateSchema,
  ModeNameSchema,
  VoteSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { andAuthor } from './author-filter.ts';
import { requireIssuedCursor } from './cursor.ts';
import { versionCountSql } from './frame-row.ts';
import { toTurn, TURN_COLUMNS } from './turn-repository.ts';
import { makeWhere } from './where.ts';

import type { TurnFrameSummary, TurnJobSummary, TurnsListInput } from '@onart/contracts';
import type { GenerateTurn, NoteTurn, TurnFeed, TurnFeedItem, TurnFeedNote } from '@onart/core';
import type { Where } from './where.ts';
import type { DatabaseSync } from 'node:sqlite';

const DEFAULT_PAGE = 50;

const TurnRidSchema = z.object({ rid: z.number() });

const FrameRowSchema = z.object({
  rid: z.number(),
  pos: z.number(),
  turn_id: z.string(),
  id: FrameIdSchema,
  status: z.string(),
  vote: VoteSchema.nullable(),
  favorite: z.number(),
  comment: z.string().nullable(),
  width: z.number(),
  height: z.number(),
  transparent: z.number().nullable(),
  ground: GroundSchema.nullable(),
  mode: ModeNameSchema,
  versions: z.number(),
  card_id: CardIdSchema.nullable(),
});

/** A card's main as `framesOf` reads it, with where the row that asked for it stands (the source) and where its card began. */
const CardRowSchema = FrameRowSchema.extend({
  src_id: FrameIdSchema,
  src_turn: z.string(),
  /** The source is the card's oldest row. */
  is_root: z.number(),
  /** The turn of the card's oldest row: where the card stands. */
  root_turn: z.string(),
});

const JobRowSchema = z.object({
  turn_id: z.string(),
  id: JobIdSchema,
  state: z.string(),
  progress: z.string().nullable(),
  frame_id: FrameIdSchema.nullable(),
});

type FrameRow = z.infer<typeof FrameRowSchema>;

const placeholders = (count: number): string => Array.from({ length: count }, () => '?').join(', ');

/** Groups rows by their turn id, keeping the rows' order. */
const groupBy = <T extends { turn_id: string }, V>(
  rows: readonly T[],
  value: (row: T) => V,
): Map<string, V[]> => {
  const groups = new Map<string, V[]>();
  for (const row of rows) {
    const group = groups.get(row.turn_id) ?? [];
    group.push(value(row));
    groups.set(row.turn_id, group);
  }
  return groups;
};

/** The page's job rows, oldest first. One query. */
const jobRowsOf = (db: DatabaseSync, ids: readonly string[]): z.infer<typeof JobRowSchema>[] =>
  db
    .prepare(
      `SELECT turn_id, id, state, progress, frame_id FROM jobs
       WHERE turn_id IN (${placeholders(ids.length)}) ORDER BY rowid`,
    )
    .all(...ids)
    .map((row) => JobRowSchema.parse(row));

/** The columns of a frame's summary, from the row `alias` names. */
const summaryColumns = (alias: string): string => `${alias}.rowid AS rid, ${alias}.position AS pos,
  ${alias}.turn_id AS turn_id, ${alias}.id AS id, ${alias}.status AS status, ${alias}.vote AS vote,
  ${alias}.favorite AS favorite, ${alias}.comment AS comment,
  json_extract(${alias}.data, '$.width') AS width, json_extract(${alias}.data, '$.height') AS height,
  json_extract(${alias}.data, '$.transparent') AS transparent, json_extract(${alias}.data, '$.mode') AS mode,
  json_extract(${alias}.data, '$.ground') AS ground, ${alias}.card_id AS card_id,
  ${versionCountSql(alias)}`;

const summaryOf = (row: FrameRow): TurnFrameSummary => ({
  id: row.id,
  status: FrameStatusSchema.parse(row.status),
  ...(row.vote === null ? {} : { vote: row.vote }),
  ...(row.favorite === 1 ? { favorite: true } : {}),
  comment: row.comment,
  width: row.width,
  height: row.height,
  ...(row.transparent === 1 ? { transparent: true } : {}),
  mode: row.mode,
  ...(row.ground === null ? {} : { ground: row.ground }),
  ...(row.card_id === null || row.card_id === row.id ? {} : { cardId: row.card_id }),
  ...(row.versions > 1 ? { versionCount: row.versions } : {}),
});

/**
 * Every frame a turn of the page asks about, as its card's main: the frames the turns made plus the ones their jobs point
 * at, each with the main of its card (`m`), the card's oldest row (where it began) and whether the asking row is that one.
 * One query; a row with no card id is its own card.
 */
const cardRowsOf = (
  db: DatabaseSync,
  projectId: string,
  ids: readonly string[],
  linked: readonly string[],
): z.infer<typeof CardRowSchema>[] =>
  db
    .prepare(
      `SELECT s.id AS src_id, s.turn_id AS src_turn,
         s.rowid = COALESCE((SELECT MIN(r.rowid) FROM frames r WHERE r.card_id = s.card_id), s.rowid) AS is_root,
         COALESCE((SELECT r.turn_id FROM frames r WHERE r.card_id = s.card_id ORDER BY r.rowid LIMIT 1), s.turn_id) AS root_turn,
         ${summaryColumns('m')}
       FROM frames s
       JOIN frames m ON m.rowid = COALESCE(
         (SELECT x.rowid FROM frames x WHERE x.card_id = s.card_id AND x.is_main = 1), s.rowid)
       WHERE s.project_id = ?
         AND (s.turn_id IN (${placeholders(ids.length)}) OR s.id IN (${placeholders(linked.length)}))`,
    )
    .all(projectId, ...ids, ...linked)
    .map((row) => CardRowSchema.parse(row));

/**
 * The page's frames, by turn id, lowest place first (the project's own order; the oldest first until the user
 * reorders). A card stands once, under the turn of its oldest row, as its main: a frame a turn made shows when
 * it is that row, so a version's own turn shows no tile and a card never moves between groups. A job that points at a frame
 * another turn made (a cache hit) lists that frame's card main under the asking turn, unless the card already stands under
 * its own turn on this page. One query.
 */
const framesOf = (
  db: DatabaseSync,
  projectId: string,
  ids: readonly string[],
  jobRows: readonly z.infer<typeof JobRowSchema>[],
): Map<string, TurnFrameSummary[]> => {
  const linked = [
    ...new Set(jobRows.flatMap((job) => (job.frame_id === null ? [] : [job.frame_id]))),
  ];
  const rows = cardRowsOf(db, projectId, ids, linked);
  const wanted = new Map<string, Map<string, FrameRow>>(ids.map((id) => [id, new Map()]));
  const add = (turnId: string, row: FrameRow): void => {
    wanted.get(turnId)?.set(row.id, row);
  };
  for (const row of rows) {
    if (row.is_root === 1) {
      add(row.src_turn, row);
    }
  }
  const bySource = new Map(rows.map((row) => [row.src_id, row]));
  for (const job of jobRows) {
    const hit = job.frame_id === null ? undefined : bySource.get(job.frame_id);
    if (hit !== undefined && hit.src_turn !== job.turn_id && !wanted.has(hit.root_turn)) {
      add(job.turn_id, hit);
    }
  }
  return new Map(
    [...wanted].map(([turnId, mains]) => [
      turnId,
      [...mains.values()].sort((a, b) => a.pos - b.pos || a.rid - b.rid).map(summaryOf),
    ]),
  );
};

const jobsOf = (jobRows: readonly z.infer<typeof JobRowSchema>[]): Map<string, TurnJobSummary[]> =>
  groupBy(jobRows, (row): TurnJobSummary => ({
    id: row.id,
    state: JobStateSchema.parse(row.state),
    ...(row.frame_id === null ? {} : { frameId: row.frame_id }),
    ...(row.progress === null
      ? {}
      : { progress: JobProgressSchema.parse(JSON.parse(row.progress)) }),
  }));

/**
 * The turns query: its `WHERE` clauses and their parameters. A page holds generation turns, import turns
 * and the notes whose turn the page cannot show; a note about a shown turn comes with that turn's
 * group instead.
 */
const turnsWhere = (filter: TurnsListInput): Where => {
  requireIssuedCursor(filter.cursor);
  // A note is a page item of its own unless the page can show its turn: same thread, same author side.
  const shown = makeWhere();
  shown.and('g.id = turns.about_turn_id');
  shown.and('g.thread_id = turns.thread_id');
  andAuthor(shown, 'g.author', filter.author);
  const where = makeWhere();
  where.and(
    `(kind IN ('generate', 'import') OR (kind = 'note' AND NOT EXISTS (SELECT 1 FROM turns g ${shown.sql()})))`,
  );
  where.eq('project_id', filter.projectId);
  andAuthor(where, 'author', filter.author);
  where.eq('thread_id', filter.threadId);
  if (filter.cursor !== undefined) {
    where.and('rowid < ?', Number(filter.cursor));
  }
  return where;
};

/** The notes about the page's turns, oldest first (the author filter applies to a note too). */
const attachedNotesOf = (
  db: DatabaseSync,
  ids: readonly string[],
  author: TurnsListInput['author'],
): Map<string, NoteTurn[]> => {
  const notes = new Map<string, NoteTurn[]>();
  if (ids.length === 0) {
    return notes;
  }
  const where = makeWhere();
  where.and(`about_turn_id IN (${placeholders(ids.length)})`, ...ids);
  // A note about a turn of another thread is a standalone item of its own thread (see `turnsWhere`).
  where.and('thread_id = (SELECT g.thread_id FROM turns g WHERE g.id = turns.about_turn_id)');
  andAuthor(where, 'author', author);
  for (const row of db
    .prepare(`SELECT ${TURN_COLUMNS} FROM turns ${where.sql()} ORDER BY rowid`)
    .all(...where.bind())) {
    const note = toTurn(row);
    if (note.kind === 'note' && note.aboutTurnId !== undefined) {
      notes.set(note.aboutTurnId, [...(notes.get(note.aboutTurnId) ?? []), note]);
    }
  }
  return notes;
};

/** The frames the notes name, as summaries by frame id; one query for all the notes of the page. */
const noteFramesOf = (
  db: DatabaseSync,
  notes: readonly NoteTurn[],
): Map<string, TurnFrameSummary> => {
  const ids = [...new Set(notes.flatMap((note) => note.frameIds ?? []))];
  if (ids.length === 0) {
    return new Map();
  }
  const rows = db
    .prepare(
      `SELECT ${summaryColumns('frames')} FROM frames WHERE id IN (${placeholders(ids.length)})`,
    )
    .all(...ids)
    .map((row) => FrameRowSchema.parse(row));
  return new Map(rows.map((row) => [row.id, summaryOf(row)]));
};

/**
 * core's `TurnFeed` over `turns`, `frames` and `jobs` (migrations 003, 008): a page is one query
 * on turns (by rowid, newest first; the opaque cursor is "everything older than this row"; the
 * author filter is a clause on it), then one on jobs and one on frames (the turns' own frames
 * plus the ones their jobs point at, so cache hits show), one on the notes about the page's
 * turns and one on the frames those and the standalone notes name. Never one query per turn.
 */
export const makeSqliteTurnFeed = (db: DatabaseSync): TurnFeed => ({
  page: (filter) => {
    const where = turnsWhere(filter);
    const limit = filter.limit ?? DEFAULT_PAGE;
    const rows = db
      .prepare(
        `SELECT rowid AS rid, ${TURN_COLUMNS}
         FROM turns ${where.sql()} ORDER BY rowid DESC LIMIT ?`,
      )
      .all(...where.bind(limit + 1));
    const pageRows = rows.slice(0, limit);
    const last = pageRows.at(-1);
    const nextCursor =
      rows.length > limit && last !== undefined ? String(TurnRidSchema.parse(last).rid) : null;
    const turns = pageRows.map(toTurn);
    const generated = turns.filter((turn): turn is GenerateTurn => turn.kind === 'generate');
    const ids = generated.map((turn) => turn.id);
    const jobRows = ids.length === 0 ? [] : jobRowsOf(db, ids);
    const uploadIds = turns.filter((turn) => turn.kind === 'import').map((turn) => turn.id);
    const frames =
      ids.length + uploadIds.length === 0
        ? new Map<string, TurnFrameSummary[]>()
        : framesOf(db, filter.projectId, [...ids, ...uploadIds], jobRows);
    const jobs = jobsOf(jobRows);
    const attached = attachedNotesOf(db, ids, filter.author);
    const noteFrames = noteFramesOf(db, [
      ...turns.filter((turn): turn is NoteTurn => turn.kind === 'note'),
      ...[...attached.values()].flat(),
    ]);
    const withFrames = (turn: NoteTurn): TurnFeedNote => ({
      turn,
      frames: (turn.frameIds ?? []).flatMap((id) => noteFrames.get(id) ?? []),
    });
    const items = turns.flatMap((turn): TurnFeedItem[] => {
      if (turn.kind === 'generate') {
        return [
          {
            kind: 'generate',
            turn,
            frames: frames.get(turn.id) ?? [],
            jobs: jobs.get(turn.id) ?? [],
            notes: (attached.get(turn.id) ?? []).map(withFrames),
          },
        ];
      }
      if (turn.kind === 'import') {
        return [{ kind: 'import', turn, frames: frames.get(turn.id) ?? [] }];
      }
      return turn.kind === 'note' ? [{ kind: 'note', note: withFrames(turn) }] : [];
    });
    return { items, nextCursor };
  },
});
