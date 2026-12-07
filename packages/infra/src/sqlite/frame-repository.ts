import { AppError, FrameIdSchema, VOTE_FILTER_BUCKETS } from '@onart/contracts';
import { z } from 'zod';

import { andAuthor } from './author-filter.ts';
import { andWorkspace } from './workspace-filter.ts';
import { orderCursor, parseOrderCursor, requireIssuedCursor } from './cursor.ts';
import { andQuery, registerFold } from './frame-query.ts';
import { makeCards, makePlaceInCard } from './frame-cards.ts';
import {
  baseNameOf,
  COLUMNS,
  NEXT_POSITION,
  SELECT,
  stored,
  toFrame,
  TRASHED_AT,
  TRASHED_AT_OF_WRITE,
} from './frame-row.ts';
import { writeOrThrow } from './sqlite-errors.ts';
import { inTransaction } from './transaction.ts';
import { makeWhere } from './where.ts';

import type { Frame, FrameId, VoteFilter } from '@onart/contracts';
import type { FrameFilter, FrameRepository } from '@onart/core';
import type { Where } from './where.ts';
import type { DatabaseSync } from 'node:sqlite';

/** The page size of a frame list whose filter names none. */
export const DEFAULT_PAGE = 50;

const PlaceRowSchema = z.object({ id: FrameIdSchema, position: z.number() });
const IdRowSchema = z.object({ id: FrameIdSchema });

/** The JSON path of an unfinished file move in a frame's `data`; `FrameSchema` drops it on read. */
const MOVING = '$.moving';

const TrashMoveSchema = z.object({ image: z.string(), sidecar: z.string() });
/** The mark in `data`: the places the files go to (`image`, `sidecar`) and, for a `movePair` move, where they come from. */
const MovingSchema = TrashMoveSchema.extend({ from: TrashMoveSchema.optional() });

/** A card's place on the board ends with its main's purge or drop (`?` is the main's frame id). */
const BOARD_LEAVE_OF_MAIN =
  'DELETE FROM board_cards WHERE card_id = (SELECT COALESCE(card_id, id) FROM frames WHERE id = ? AND is_main = 1)';

/**
 * `FrameRepository.relocate`: one `UPDATE` of the placement columns (project, thread, turn, file name) beside
 * everything `update` writes. The row id and the card stay; a main that changes project takes the first place of the new project's
 * own order, one that stays in its project (a restore from the trash) keeps the place it had, a version has none; a
 * file name the new place already holds is the `UNIQUE (project, thread, base_name)` net, answered as `CONFLICT`. With a `card` the
 * row takes it first, in one transaction with the `UPDATE`: a write that fails changes neither (the version that leaves its card on
 * a restore keeps its card and its trash).
 */
const makeRelocate = (
  db: DatabaseSync,
  placeInCard: ReturnType<typeof makePlaceInCard>,
): FrameRepository['relocate'] => {
  const relocate = db.prepare(
    `UPDATE frames SET project_id = :projectId, thread_id = :threadId, turn_id = :turnId, base_name = :baseName,
       status = :status, vote = :vote, favorite = :favorite, comment = :comment, data = :data,
       trashed_at = ${TRASHED_AT_OF_WRITE},
       position = CASE WHEN is_main = 0 THEN 0 WHEN project_id = :projectId THEN position ELSE ${NEXT_POSITION} END
     WHERE id = :id`,
  );
  // a main that changes project joins the flow of its new section: its place on the board ends (a restore into the same project keeps it)
  const leaveBoard = db.prepare(
    `DELETE FROM board_cards WHERE card_id = (SELECT COALESCE(card_id, id) FROM frames
       WHERE id = :id AND is_main = 1 AND project_id <> :projectId)`,
  );
  return (frame, card) => {
    const { status, vote, favorite, comment, ...body } = stored(frame);
    const write = (): void => {
      let changes: number | bigint = 0;
      leaveBoard.run({ id: frame.id, projectId: frame.projectId });
      writeOrThrow(
        () => {
          changes = relocate.run({
            id: frame.id,
            projectId: frame.projectId,
            threadId: frame.threadId,
            turnId: frame.turnId,
            baseName: baseNameOf(frame),
            status,
            trashedAt: frame.trashedAt ?? null,
            vote: vote ?? null,
            favorite: favorite === true ? 1 : 0,
            comment: comment ?? null,
            data: JSON.stringify(body),
          }).changes;
        },
        `The file name ${baseNameOf(frame)} is already taken in the new place of frame ${frame.id}`,
        { id: frame.id },
      );
      if (changes === 0) {
        throw new AppError('NOT_FOUND', `No frame ${frame.id}`, { details: { id: frame.id } });
      }
    };
    inTransaction(db, () => {
      if (card !== undefined) {
        placeInCard(frame.id, card);
      }
      write();
    });
  };
};

/** The reads and writes of a project's own order: its active mains, positions written together, ids by position. */
const makePositions = (
  db: DatabaseSync,
): Pick<FrameRepository, 'listOrder' | 'setPositions' | 'inPositionOrder' | 'inTimeOrder'> => {
  const order = db.prepare(
    "SELECT id, position FROM frames WHERE project_id = ? AND status = 'active' AND is_main = 1 ORDER BY position DESC, rowid DESC",
  );
  const place = db.prepare('UPDATE frames SET position = ? WHERE id = ?');
  const idsBy = (ids: readonly FrameId[], by: string): FrameId[] =>
    ids.length === 0
      ? []
      : db
          .prepare(
            `SELECT id FROM frames WHERE id IN (${ids.map(() => '?').join(', ')}) ORDER BY ${by}`,
          )
          .all(...ids)
          .map((row) => IdRowSchema.parse(row).id);
  return {
    inTimeOrder: (ids) => idsBy(ids, 'rowid DESC'),
    listOrder: (projectId) => order.all(projectId).map((row) => PlaceRowSchema.parse(row)),
    setPositions: (places) => {
      inTransaction(db, () => {
        for (const one of places) {
          place.run(one.position, one.id);
        }
      });
    },
    inPositionOrder: (ids) => idsBy(ids, 'position, rowid'),
  };
};

/**
 * `FrameRepository.markMove`, `pendingMove` and `listMoves`: the unfinished file move lives in the frame's
 * `data` under `moving`, which `FrameSchema` drops on read and `update` / `relocate` overwrite: the statement that writes the
 * row ends the journal in the same step. `trashedNames` reads the trashed rows' file paths and recorded move targets.
 */
const makeMoveMarks = (
  db: DatabaseSync,
): Pick<FrameRepository, 'markMove' | 'pendingMove' | 'listMoves' | 'trashedNames'> => {
  // SQLite's lower() folds ASCII only: the trashed rows' paths are folded in JS
  const trashedFiles = db.prepare(
    `SELECT json_extract(data, '$.files.image.win') AS image, json_extract(data, '$.files.sidecar.win') AS sidecar,
            json_extract(data, '${MOVING}.image') AS movingImage, json_extract(data, '${MOVING}.sidecar') AS movingSidecar
       FROM frames WHERE status = 'trashed'`,
  );
  const markMove = db.prepare(
    `UPDATE frames SET data = json_set(data, '${MOVING}', json(?)) WHERE id = ?`,
  );
  const clearMove = db.prepare(
    `UPDATE frames SET data = json_remove(data, '${MOVING}') WHERE id = ?`,
  );
  const moving = db.prepare(
    `SELECT ${COLUMNS}, json_extract(data, '${MOVING}') AS "to" FROM frames
       WHERE json_extract(data, '${MOVING}') IS NOT NULL ORDER BY rowid`,
  );
  const markOf = db.prepare(
    `SELECT json_extract(data, '${MOVING}') AS "to" FROM frames WHERE id = ?`,
  );
  const parsedMark = (mark: string) => {
    const { from, ...to } = MovingSchema.parse(JSON.parse(mark));
    return { to, ...(from === undefined ? {} : { from }) };
  };
  return {
    trashedNames: () =>
      new Set(
        trashedFiles
          .all()
          .flatMap((row) => [row.image, row.sidecar, row.movingImage, row.movingSidecar])
          .flatMap((named) => (typeof named === 'string' ? [named.toLowerCase()] : [])),
      ),
    markMove: (id, move) => {
      const result =
        move === undefined
          ? clearMove.run(id)
          : markMove.run(
              JSON.stringify({
                image: move.to.image,
                sidecar: move.to.sidecar,
                ...(move.from === undefined
                  ? {}
                  : { from: { image: move.from.image, sidecar: move.from.sidecar } }),
              }),
              id,
            );
      if (Number(result.changes) === 0) {
        throw new AppError('NOT_FOUND', `No frame ${id}`, { details: { id } });
      }
    },
    pendingMove: (id) => {
      const row = markOf.get(id);
      const mark = row === undefined ? null : z.object({ to: z.string().nullable() }).parse(row).to;
      return mark === null ? undefined : parsedMark(mark);
    },
    listMoves: () =>
      moving.all().map((row) => {
        const { to: mark } = z.object({ to: z.string() }).parse(row);
        return { frame: toFrame(row).frame, ...parsedMark(mark) };
      }),
  };
};

/** `FrameRepository.drop`, in foreign-key order (`?` is the frame id): the jobs forget the frame, its journal entries and the row go. */
const DROP_STATEMENTS = [
  BOARD_LEAVE_OF_MAIN,
  'UPDATE jobs SET frame_id = NULL WHERE frame_id = ?',
  'DELETE FROM pick_journal WHERE frame_id = ?',
  'DELETE FROM frames WHERE id = ?',
] as const;

/**
 * `FrameRepository.relocate` (a frame changes project, in this database) and `drop` (a frame leaves it for another's):
 * `drop` runs {@link DROP_STATEMENTS} in one transaction.
 */
const makeMoves = (
  db: DatabaseSync,
  placeInCard: ReturnType<typeof makePlaceInCard>,
): Pick<FrameRepository, 'relocate' | 'drop'> => {
  const drops = DROP_STATEMENTS.map((sql) => db.prepare(sql));
  return {
    relocate: makeRelocate(db, placeInCard),
    drop: (id) => {
      inTransaction(db, () => {
        for (const statement of drops) {
          statement.run(id);
        }
      });
    },
  };
};

/**
 * core's `FrameRepository` over the `frames` table (migration 003). The frame's JSON is kept
 * whole (without its status, vote, favourite mark and comment, which are columns) and a few columns serve the
 * queries; `list` pages one project by its own order `(position, rowid)`, the trash by `(trashed_at, rowid)` and every other list by rowid, so the opaque cursor is "everything after this row" of its kind.
 * `update` comes with migration 006, comments with 008, the vote (it was a star) with 015, the favourite mark with 017, the collections with 026 (`collection` filters by them; a purge ends a frame's), the own order with 018, the cards
 * (`card_id`, `is_main`; `insert`, `setMain`, `versionsOf` are in `frame-cards.ts`) with 022, the time of the trash (`trashed_at`; `update` and `relocate` write it with the status) with 023. A row written before the origin was recorded has no `origin` in
 * its JSON and reads as generated; an imported frame stores `job_id` as `''`.
 */
export const makeSqliteFrames = (db: DatabaseSync): FrameRepository => {
  registerFold(db);
  const placeInCard = makePlaceInCard(db);
  const byId = db.prepare(`${SELECT} WHERE id = ?`);
  const byKey = db.prepare(
    `${SELECT} WHERE project_id = ? AND key = ? AND status = 'active' ORDER BY rowid LIMIT 1`,
  );
  const nameTaken = db.prepare(
    'SELECT 1 AS taken FROM frames WHERE project_id = ? AND base_name = ? LIMIT 1',
  );
  // the frames of a model, by the `model` the frame's JSON holds; `json_each` takes the ids as one JSON list
  const drawn = db.prepare(
    `SELECT DISTINCT json_extract(data, '$.model') AS model FROM frames
     WHERE json_extract(data, '$.model') IN (SELECT value FROM json_each(?))`,
  );
  const update = db.prepare(
    `UPDATE frames SET status = :status, vote = :vote, favorite = :favorite, comment = :comment, data = :data,
       trashed_at = ${TRASHED_AT_OF_WRITE}
     WHERE id = :id`,
  );
  // a purged frame is in no collection: its membership ends with its files
  const leaveCollections = db.prepare('DELETE FROM collection_frames WHERE frame_id = ?');
  // a purged main ends its card's place on the board
  const leaveBoard = db.prepare(BOARD_LEAVE_OF_MAIN);
  const picked = db.prepare(
    `${SELECT} WHERE project_id = :projectId AND status <> 'purged' AND (:threadId IS NULL OR thread_id = :threadId)
       AND (vote IS NOT NULL OR comment IS NOT NULL) ORDER BY rowid`,
  );
  return {
    ...makeCards(db, placeInCard),
    findById: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toFrame(row).frame;
    },
    findActiveByKey: (projectId, key) => {
      const row = byKey.get(projectId, key);
      return row === undefined ? undefined : toFrame(row).frame;
    },
    baseNameTaken: (projectId, baseName) => nameTaken.get(projectId, baseName) !== undefined,
    modelsDrawn: (ids) =>
      ids.length === 0
        ? new Set()
        : new Set(drawn.all(JSON.stringify(ids)).map((row) => String(row.model))),
    update: (frame) => {
      const { status, vote, favorite, comment, ...body } = stored(frame);
      inTransaction(db, () => {
        const result = update.run({
          id: frame.id,
          status,
          trashedAt: frame.trashedAt ?? null,
          vote: vote ?? null,
          favorite: favorite === true ? 1 : 0,
          comment: comment ?? null,
          data: JSON.stringify(body),
        });
        if (result.changes === 0) {
          throw new AppError('NOT_FOUND', `No frame ${frame.id}`, { details: { id: frame.id } });
        }
        if (status === 'purged') {
          leaveCollections.run(frame.id);
          leaveBoard.run(frame.id);
        }
      });
    },
    ...makeMoves(db, placeInCard),
    ...makeMoveMarks(db),
    list: (filter) => listFrames(db, filter),
    ...makePositions(db),
    listPicked: ({ projectId, threadId }) =>
      picked.all({ projectId, threadId: threadId ?? null }).map((row) => toFrame(row).frame),
  };
};

/**
 * The fold of `versions: 'main'` over rows of any status: a card's main, and a trashed version that does not fold
 * under a main in the trash: one deleted alone (no `trashedFrom.card`), or one a whole card's act left behind (a failure midway, its
 * main active or gone), which would otherwise lie in the trash with no tile to bring it back by.
 */
const MAINS_AND_LONE_TRASHED = `(is_main = 1 OR (status = 'trashed' AND (
  json_extract(data, '$.trashedFrom.card') IS NOT 1
  OR NOT EXISTS (SELECT 1 FROM frames held WHERE held.card_id = frames.card_id AND held.is_main = 1 AND held.status = 'trashed'))))`;

/** The vote filter's buckets as SQL: a frame with no vote has a NULL `vote`. */
const andVote = (where: Where, vote: VoteFilter | undefined): void => {
  if (vote === undefined) {
    return;
  }
  const buckets = VOTE_FILTER_BUCKETS[vote];
  const votes = buckets.filter((bucket) => bucket !== 'none');
  const parts = [
    ...(buckets.includes('none') ? ['vote IS NULL'] : []),
    ...(votes.length > 0 ? [`vote IN (${votes.map(() => '?').join(', ')})`] : []),
  ];
  where.and(`(${parts.join(' OR ')})`, ...votes);
};

/** The `WHERE` of the filters every list shares (the page cursor is the list's own). */
const filterWhere = (filter: FrameFilter): Where => {
  const where = makeWhere();
  where.eq('project_id', filter.projectId);
  andWorkspace(where, 'project_id', filter);
  where.eq('thread_id', filter.threadId);
  where.eq('turn_id', filter.turnId);
  where.eq('status', filter.status);
  andVote(where, filter.vote);
  if (filter.favorite !== undefined) {
    where.eq('favorite', filter.favorite ? 1 : 0);
  }
  if (filter.collection !== undefined) {
    where.and(
      'id IN (SELECT frame_id FROM collection_frames WHERE collection_id = ?)',
      filter.collection,
    );
  }
  andAuthor(where, "json_extract(data, '$.author')", filter.author);
  andQuery(where, filter.query);
  if (filter.versions === 'main') {
    where.and(filter.status === 'active' ? 'is_main = 1' : MAINS_AND_LONE_TRASHED);
  }
  return where;
};

/** How a list is ordered: the SQL column its cursor position is, and which of a read row gives that position. */
interface ListOrder {
  readonly by: string;
  readonly of: (row: { pos: number; trashedAt: number }) => number;
}

/**
 * The order of a list, or `undefined` for row id alone: the trash comes newest first, by when its frames entered it; one project's
 * other frames (not «Обране») come in its own order. Both page with `orderCursor`.
 */
const orderOf = (filter: FrameFilter): ListOrder | undefined => {
  if (filter.status === 'trashed') {
    return { by: TRASHED_AT, of: (row) => row.trashedAt };
  }
  return filter.projectId !== undefined &&
    filter.favorite !== true &&
    filter.collection === undefined
    ? { by: 'position', of: (row) => row.pos }
    : undefined;
};

const listFrames = (
  db: DatabaseSync,
  filter: FrameFilter,
): { items: Frame[]; nextCursor: string | null } => {
  const order = orderOf(filter);
  const after = order === undefined ? undefined : parseOrderCursor(filter.cursor);
  if (order === undefined) {
    requireIssuedCursor(filter.cursor);
  }
  const where = filterWhere(filter);
  if (order !== undefined && after !== undefined) {
    where.and(
      `(${order.by} < ? OR (${order.by} = ? AND rowid < ?))`,
      after.position,
      after.position,
      after.rid,
    );
  } else if (order === undefined && filter.cursor !== undefined) {
    where.and('rowid < ?', Number(filter.cursor));
  }
  const limit = filter.limit ?? DEFAULT_PAGE;
  const sql = `${SELECT} ${where.sql()} ORDER BY ${order === undefined ? 'rowid DESC' : `${order.by} DESC, rowid DESC`} LIMIT ?`;
  const rows = db
    .prepare(sql)
    .all(...where.bind(limit + 1))
    .map(toFrame);
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const cursorOf = (row: { pos: number; rid: number; trashedAt: number }): string =>
    order === undefined ? String(row.rid) : orderCursor(order.of(row), row.rid);
  return {
    items: page.map((row) => row.frame),
    nextCursor: rows.length > limit && last !== undefined ? cursorOf(last) : null,
  };
};
