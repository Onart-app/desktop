import { CardIdSchema, FrameSchema, VoteSchema } from '@onart/contracts';
import { z } from 'zod';

import type { Frame } from '@onart/contracts';

const FrameRowSchema = z.object({
  rid: z.number(),
  pos: z.number(),
  status: z.string(),
  vote: VoteSchema.nullable(),
  favorite: z.number(),
  comment: z.string().nullable(),
  data: z.string(),
  tombstone: z.string().nullable(),
  tombstone_soft: z.number().nullable(),
  card_id: CardIdSchema.nullable(),
  is_main: z.number(),
  trashed_at: z.number().nullable(),
  versions: z.number(),
});

/** The file name without folders and extension: the frame's unique name in its thread. */
export const baseNameOf = (frame: Frame): string =>
  (frame.files.image.win.split('\\').at(-1) ?? '').replace(/\.[^.]+$/, '');

/**
 * A row as a `Frame`: the stored JSON plus the status, vote, favourite and comment columns, checked on read. A frame that
 * is its own card, is its card's main and has no other version of its status reads with none of `cardId`, `main` and
 * `versionCount`, so a studio without versions answers as it always did. A row with no card id (a raw insert) is its own card.
 */
export const toFrame = (
  row: unknown,
): { rid: number; pos: number; trashedAt: number; frame: Frame } => {
  const parsed = FrameRowSchema.parse(row);
  const body = JSON.parse(parsed.data) as Record<string, unknown>;
  return {
    rid: parsed.rid,
    pos: parsed.pos,
    trashedAt: parsed.trashed_at ?? 0,
    frame: FrameSchema.parse({
      ...body,
      status: parsed.status,
      ...(parsed.vote === null ? {} : { vote: parsed.vote }),
      ...(parsed.favorite === 1 ? { favorite: true } : {}),
      comment: parsed.comment,
      ...(parsed.card_id === null || parsed.card_id === body.id ? {} : { cardId: parsed.card_id }),
      ...(parsed.is_main === 1 ? {} : { main: false }),
      ...(parsed.status === 'trashed' && parsed.trashed_at !== null
        ? { trashedAt: parsed.trashed_at }
        : {}),
      ...(parsed.versions > 1 ? { versionCount: parsed.versions } : {}),
      ...(parsed.tombstone === null ? {} : { projectDeleted: true, projectName: parsed.tombstone }),
      ...(parsed.tombstone_soft === 1 ? { projectTrashed: true } : {}),
    }),
  };
};

/**
 * A frame as it is stored: without what is read from its project's row (`projectDeleted`, `projectName`, `projectTrashed`), from the card
 * columns (`cardId`, `main`, `versionCount`: only `insert` and `setMain` write those) and from `trashed_at` (`trashedAt`).
 */
export const stored = (frame: Frame): Frame => {
  const rest = { ...frame };
  delete rest.projectDeleted;
  delete rest.projectName;
  delete rest.projectTrashed;
  delete rest.cardId;
  delete rest.main;
  delete rest.versionCount;
  delete rest.trashedAt;
  return rest;
};

/** The next position of a project's own order, taken inside the statement that stores the frame (a race cannot share one). */
export const NEXT_POSITION =
  '(SELECT COALESCE(MAX(position), 0) + 1 FROM frames WHERE project_id = :projectId)';

/** The same for an `UPDATE frames` of one row: one above the highest position of that row's own project. */
export const NEXT_POSITION_OF_ROW =
  '(SELECT COALESCE(MAX(f.position), 0) + 1 FROM frames f WHERE f.project_id = frames.project_id)';

/**
 * The count of a tile's badge, as the column `versions` of `frames`' row (or its alias `row`), read per row by `frames_by_card`: an active
 * tile counts its card's active rows, a card's tile in the trash the rows trashed with it, which restore and purge with it. A
 * version trashed alone, and a row with no card id, are alone.
 */
export const versionCountSql = (row: string): string =>
  `CASE WHEN ${row}.card_id IS NULL OR (${row}.status = 'trashed' AND ${row}.is_main = 0) THEN 1
     WHEN ${row}.status = 'trashed' THEN (SELECT COUNT(*) FROM frames v WHERE v.card_id = ${row}.card_id
       AND v.status = 'trashed' AND json_extract(v.data, '$.trashedFrom.card') IS 1)
     ELSE (SELECT COUNT(*) FROM frames v WHERE v.card_id = ${row}.card_id AND v.status = ${row}.status) END AS versions`;

/** The name of the frame's project when it is a tombstone, else NULL. */
const TOMBSTONE =
  '(SELECT p.name FROM projects p WHERE p.id = frames.project_id AND p.deleted_at IS NOT NULL) AS tombstone';

/** 1 when that tombstone was sent to the trash (`soft_slug` set, it can come back), 0 for an old full burial, NULL for no tombstone. */
const TOMBSTONE_SOFT =
  '(SELECT p.soft_slug IS NOT NULL FROM projects p WHERE p.id = frames.project_id AND p.deleted_at IS NOT NULL) AS tombstone_soft';

/**
 * The value of the column `trashed_at` a write gives a row of `status` (`:status`) and the frame's `trashedAt` (`:trashedAt`): the
 * time of the trash while the row lies in it, NULL on any row that is not (a restore or a purge clears it, so no stale time
 * stays). A trashed row written with no time keeps the one it holds (a vote on it), else has none and sorts last.
 */
export const TRASHED_AT_OF_WRITE =
  "CASE WHEN :status = 'trashed' THEN COALESCE(:trashedAt, trashed_at) ELSE NULL END";

/** What the trash's list orders by: a trashed row with no time (a raw insert) sorts last. */
export const TRASHED_AT = 'COALESCE(trashed_at, 0)';

/** What {@link toFrame} reads. */
export const COLUMNS = `rowid AS rid, position AS pos, status, vote, favorite, comment, data, card_id, is_main, trashed_at,
  ${versionCountSql('frames')}, ${TOMBSTONE}, ${TOMBSTONE_SOFT}`;
/** `SELECT` of {@link COLUMNS}; the caller adds the `WHERE`. */
export const SELECT = `SELECT ${COLUMNS} FROM frames`;
