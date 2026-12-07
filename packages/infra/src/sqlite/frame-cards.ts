import { AppError, cardIdOf, FrameIdSchema, VoteSchema } from '@onart/contracts';
import { z } from 'zod';

import {
  baseNameOf,
  NEXT_POSITION,
  NEXT_POSITION_OF_ROW,
  SELECT,
  stored,
  toFrame,
} from './frame-row.ts';
import { writeOrThrow } from './sqlite-errors.ts';
import { inTransaction } from './transaction.ts';

import type { Frame, FrameId } from '@onart/contracts';
import type { FrameRepository } from '@onart/core';
import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

/** What a card's main hands to the version that replaces it: its place in the project's own order and the user's marks. */
const MainRowSchema = z.object({
  id: FrameIdSchema,
  pos: z.number(),
  vote: VoteSchema.nullable(),
  favorite: z.number(),
  comment: z.string().nullable(),
});
type MainRow = z.infer<typeof MainRowSchema>;

/** What `passMain` hands over when the card has no main (a damaged card): no marks, the first place of the project. */
const NO_MAIN = { id: null, pos: null, vote: null, favorite: 0, comment: null } as const;

const HeldRowSchema = z.object({ card_id: z.string().nullable(), is_main: z.number() });

/** The `trashed_at` of a frame stored as it is: its time while it lies in the trash, else none. */
const trashedAtOf = (frame: Frame): number | null =>
  frame.status === 'trashed' ? (frame.trashedAt ?? null) : null;

/**
 * The bound values of the `INSERT` of a frame into `card`: a version (`takes` undefined and not `asMain`) holds no mark and no
 * place; a main takes the marks and the place of the main it replaces (`takes`), else its own marks and the first place.
 */
const insertParams = (
  frame: Frame,
  { card, asMain, takes }: { card: string; asMain: boolean; takes: MainRow | undefined },
): Record<string, SQLInputValue> => {
  const { status, vote, favorite, comment, ...body } = stored(frame);
  const own = asMain
    ? { vote: vote ?? null, favorite: favorite === true ? 1 : 0, comment: comment ?? null }
    : { vote: null, favorite: 0, comment: null };
  const marks = takes ?? own;
  return {
    id: frame.id,
    key: frame.key,
    projectId: frame.projectId,
    threadId: frame.threadId,
    turnId: frame.turnId,
    // An uploaded picture has no job; the column is NOT NULL and never read back (`data` is the frame).
    jobId: frame.jobId ?? '',
    status,
    vote: marks.vote,
    favorite: marks.favorite,
    comment: marks.comment,
    baseName: baseNameOf(frame),
    data: JSON.stringify(body),
    createdAt: frame.createdAt,
    cardId: card,
    isMain: asMain ? 1 : 0,
    trashedAt: trashedAtOf(frame),
    position: asMain ? (takes?.pos ?? null) : 0,
  };
};

/**
 * Puts a row in a card with one `UPDATE`: as that card's main (`leaveCard`), where a version, which holds no place, takes the first
 * place of its project and a main keeps its own place and marks; or as a version of the card (`main: false`), which holds no mark and
 * no place. It runs on its own for `leaveCard` and inside `relocate`'s transaction for a row that takes a card with its new place.
 */
export const makePlaceInCard = (db: DatabaseSync) => {
  const asMain = db.prepare(
    `UPDATE frames SET card_id = :card, is_main = 1,
       position = CASE WHEN is_main = 1 THEN position ELSE ${NEXT_POSITION_OF_ROW} END WHERE id = :id`,
  );
  const asVersion = db.prepare(
    `UPDATE frames SET card_id = :card, is_main = 0, position = 0, vote = NULL, favorite = 0, comment = NULL WHERE id = :id`,
  );
  return (id: FrameId, card: { readonly id: string; readonly main: boolean }): void => {
    const changes = (card.main ? asMain : asVersion).run({ id, card: card.id }).changes;
    if (changes === 0) {
      throw new AppError('NOT_FOUND', `No frame ${id}`, { details: { id } });
    }
  };
};

const PROMOTE_SQL = `UPDATE frames SET is_main = 1, position = COALESCE(:position, ${NEXT_POSITION_OF_ROW}),
  vote = :vote, favorite = :favorite, comment = :comment WHERE id = :id`;

/** The collections follow the card's main (migration 026), as the marks do. */
const PASS_COLLECTIONS_SQL = 'UPDATE collection_frames SET frame_id = :to WHERE frame_id = :from';

const INSERT_SQL = `INSERT INTO frames (id, key, project_id, thread_id, turn_id, job_id, status, vote, favorite, comment, base_name, data,
    created_at, card_id, is_main, trashed_at, position)
  VALUES (:id, :key, :projectId, :threadId, :turnId, :jobId, :status, :vote, :favorite, :comment, :baseName, :data,
    :createdAt, :cardId, :isMain, :trashedAt, COALESCE(:position, ${NEXT_POSITION}))`;

/**
 * `FrameRepository.insert`, `setMain`, `leaveCard` and `versionsOf` (migration 022): the only statements that write `card_id`
 * and `is_main`. A card keeps its marks (position, vote, favourite, comment) and its collections (026) on its main row alone; a change of main moves
 * them to the new main in the transaction that flips the flags, so the unique index `frames_one_main` is never in doubt and a
 * crash never leaves a card with two sets of marks or none.
 */
export const makeCards = (
  db: DatabaseSync,
  placeInCard: ReturnType<typeof makePlaceInCard>,
): Pick<FrameRepository, 'insert' | 'setMain' | 'leaveCard' | 'versionsOf'> => {
  const mainOf = db.prepare(
    'SELECT id, position AS pos, vote, favorite, comment FROM frames WHERE card_id = ? AND is_main = 1',
  );
  const held = db.prepare('SELECT card_id, is_main FROM frames WHERE id = ?');
  const demote = db.prepare(
    'UPDATE frames SET is_main = 0, position = 0, vote = NULL, favorite = 0, comment = NULL WHERE id = ?',
  );
  const promote = db.prepare(PROMOTE_SQL);
  const passCollections = db.prepare(PASS_COLLECTIONS_SQL);
  const insert = db.prepare(INSERT_SQL);
  const versions = db.prepare(
    `${SELECT} WHERE card_id = :card OR (card_id IS NULL AND id = :card) ORDER BY rowid`,
  );
  const currentMain = (card: string): MainRow | undefined => {
    const row = mainOf.get(card);
    return row === undefined ? undefined : MainRowSchema.parse(row);
  };
  /** Makes `id` the main of `card`: the old main's marks and place move to it. Returns the old main's id. */
  const passMain = (id: FrameId, card: string): FrameId => {
    const main = currentMain(card);
    if (main !== undefined) {
      demote.run(main.id);
      passCollections.run({ from: main.id, to: id });
    }
    const handed = main ?? NO_MAIN;
    promote.run({
      id,
      position: handed.pos,
      vote: handed.vote,
      favorite: handed.favorite,
      comment: handed.comment,
    });
    return handed.id ?? id;
  };
  return {
    insert: (frame, options) => {
      const asMain = options?.asMain !== false;
      const card = cardIdOf(frame);
      inTransaction(db, () => {
        const main = currentMain(card);
        if (!asMain && main === undefined) {
          throw new AppError('INVALID_INPUT', `Card ${card} has no main to hold a version of`, {
            details: { id: frame.id, cardId: card },
          });
        }
        const takes = asMain ? main : undefined;
        if (takes !== undefined) {
          demote.run(takes.id);
        }
        writeOrThrow(
          () => {
            insert.run(insertParams(frame, { card, asMain, takes }));
          },
          `Frame ${frame.id}, its file name ${baseNameOf(frame)} or the main of its card is already taken`,
          { id: frame.id },
        );
        if (takes !== undefined) {
          passCollections.run({ from: takes.id, to: frame.id });
        }
      });
    },
    setMain: (id) =>
      inTransaction(db, () => {
        const row = held.get(id);
        if (row === undefined) {
          throw new AppError('NOT_FOUND', `No frame ${id}`, { details: { id } });
        }
        const { card_id: card, is_main: isMain } = HeldRowSchema.parse(row);
        return isMain === 1 || card === null ? id : passMain(id, card);
      }),
    leaveCard: (id, cardId) => {
      placeInCard(id, { id: cardId, main: true });
    },
    versionsOf: (cardId) => versions.all({ card: cardId }).map((row) => toFrame(row).frame),
  };
};
