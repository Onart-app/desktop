import { AuthorSchema, PickActionSchema, FrameIdSchema, ThreadIdSchema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';
import { makeWhere } from './where.ts';

import type { PickJournal, PickJournalEntry } from '@onart/core';
import type { Where } from './where.ts';
import type { DatabaseSync } from 'node:sqlite';

const RowSchema = z.object({
  seq: z.number().int().positive(),
  frame_id: FrameIdSchema,
  thread_id: ThreadIdSchema,
  action: PickActionSchema,
  author: AuthorSchema,
  at: z.string(),
  comment: z.string().nullable(),
});

const toEntry = (row: unknown): PickJournalEntry => {
  const parsed = RowSchema.parse(row);
  return {
    seq: parsed.seq,
    frameId: parsed.frame_id,
    threadId: parsed.thread_id,
    action: parsed.action,
    author: parsed.author,
    at: parsed.at,
    ...(parsed.action === 'comment' ? { comment: parsed.comment } : {}),
  };
};

/** The `WHERE` clauses of a journal read; a project is judged through its threads. */
const scope = (
  where: Where,
  filter: { projectId?: string | undefined; threadId?: string | undefined },
): void => {
  if (filter.projectId !== undefined) {
    where.and('thread_id IN (SELECT id FROM threads WHERE project_id = ?)', filter.projectId);
  }
  where.eq('thread_id', filter.threadId);
};

/**
 * core's `PickJournal` over the `pick_journal` table (migrations 006, 008): append-only, `seq`
 * is the table's AUTOINCREMENT so it never repeats and only grows. A `comment` entry carries
 * the new text (`null`: deleted) in the `comment` column.
 */
export const makeSqlitePickJournal = (db: DatabaseSync): PickJournal => {
  const insert = db.prepare(
    `INSERT INTO pick_journal (frame_id, thread_id, action, author, at, comment)
     VALUES (:frameId, :threadId, :action, :author, :at, :comment)`,
  );
  return {
    append: (draft) => {
      let seq = 0;
      writeOrThrow(
        () => {
          seq = Number(
            insert.run({
              frameId: draft.frameId,
              threadId: draft.threadId,
              action: draft.action,
              author: draft.author,
              at: draft.at,
              comment: draft.action === 'comment' ? (draft.comment ?? null) : null,
            }).lastInsertRowid,
          );
        },
        `The pick journal refused an entry for frame ${draft.frameId}`,
        { id: draft.frameId },
      );
      return { ...draft, seq };
    },
    list: (filter = {}) => {
      const where = makeWhere();
      where.and('seq > ?', filter.sinceSeq ?? 0);
      scope(where, filter);
      return db
        .prepare(`SELECT * FROM pick_journal ${where.sql()} ORDER BY seq LIMIT ?`)
        .all(...where.bind(filter.limit ?? -1))
        .map(toEntry);
    },
    newestSeq: (filter = {}) => {
      const where = makeWhere();
      scope(where, filter);
      const row = db
        .prepare(`SELECT MAX(seq) AS newest FROM pick_journal ${where.sql()}`)
        .get(...where.bind());
      return z.object({ newest: z.number().nullable() }).parse(row).newest ?? 0;
    },
  };
};
