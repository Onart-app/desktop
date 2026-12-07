import { AppError, readStored, TurnSchema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { Turn } from '@onart/contracts';
import type { TurnRepository } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const TurnRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  thread_id: z.string(),
  author: z.string(),
  kind: z.string(),
  message: z.string().nullable(),
  request: z.string().nullable(),
  job_ids: z.string(),
  frame_ids: z.string().nullable(),
  about_turn_id: z.string().nullable(),
  created_at: z.string(),
});

/** The columns `toTurn` reads; every query that feeds it selects these. */
export const TURN_COLUMNS =
  'id, project_id, thread_id, author, kind, message, request, job_ids, frame_ids, about_turn_id, created_at';

/** A row as a `Turn`, checked against the contract on read. */
export const toTurn = (row: unknown): Turn => {
  const parsed = TurnRowSchema.parse(row);
  return readStored(TurnSchema, {
    id: parsed.id,
    projectId: parsed.project_id,
    threadId: parsed.thread_id,
    author: parsed.author,
    kind: parsed.kind,
    ...(parsed.message === null ? {} : { message: parsed.message }),
    ...(parsed.request === null ? {} : { request: JSON.parse(parsed.request) as unknown }),
    jobIds: JSON.parse(parsed.job_ids) as unknown,
    ...(parsed.frame_ids === null ? {} : { frameIds: JSON.parse(parsed.frame_ids) as unknown }),
    ...(parsed.about_turn_id === null ? {} : { aboutTurnId: parsed.about_turn_id }),
    createdAt: parsed.created_at,
  });
};

/** A generation or post-processing turn: the kinds with a request and jobs. */
const hasRequest = (turn: Turn): turn is Extract<Turn, { kind: 'generate' | 'postprocess' }> =>
  turn.kind === 'generate' || turn.kind === 'postprocess';

/** core's `TurnRepository` over the `turns` table (migrations 003, 008); import turns are stored like notes. */
export const makeSqliteTurns = (db: DatabaseSync): TurnRepository => {
  const byId = db.prepare(`SELECT ${TURN_COLUMNS} FROM turns WHERE id = ?`);
  const byThread = db.prepare(
    `SELECT ${TURN_COLUMNS} FROM turns WHERE thread_id = ? ORDER BY created_at, rowid`,
  );
  const newestBy = db.prepare(
    `SELECT ${TURN_COLUMNS} FROM turns WHERE thread_id = ? AND author = ? AND kind = 'generate'
     ORDER BY rowid DESC LIMIT 1`,
  );
  const insert = db.prepare(
    `INSERT INTO turns (${TURN_COLUMNS}) VALUES (:id, :projectId, :threadId, :author, :kind, :message, :request, :jobIds, :frameIds, :aboutTurnId, :createdAt)`,
  );
  const grow = db.prepare('UPDATE turns SET job_ids = :jobIds WHERE id = :id');
  return {
    appendJobs: (id, jobIds) => {
      const row = byId.get(id);
      const turn = row === undefined ? undefined : toTurn(row);
      if (turn === undefined || !hasRequest(turn)) {
        throw new AppError('NOT_FOUND', `No turn ${id} with jobs`, { details: { id } });
      }
      grow.run({ id, jobIds: JSON.stringify([...turn.jobIds, ...jobIds]) });
    },
    findById: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toTurn(row);
    },
    listByThread: (threadId) => byThread.all(threadId).map(toTurn),
    newestGenerateBy: (threadId, author) => {
      const row = newestBy.get(threadId, author);
      const turn = row === undefined ? undefined : toTurn(row);
      return turn?.kind === 'generate' ? turn : undefined;
    },
    insert: (turn) => {
      writeOrThrow(
        () => {
          insert.run({
            id: turn.id,
            projectId: turn.projectId,
            threadId: turn.threadId,
            author: turn.author,
            kind: turn.kind,
            message: turn.message ?? null,
            // a note and an import turn have no request and no jobs
            request: hasRequest(turn) ? JSON.stringify(turn.request) : null,
            jobIds: JSON.stringify(hasRequest(turn) ? turn.jobIds : []),
            frameIds:
              turn.kind === 'note' && turn.frameIds !== undefined
                ? JSON.stringify(turn.frameIds)
                : null,
            aboutTurnId: turn.kind === 'note' ? (turn.aboutTurnId ?? null) : null,
            createdAt: turn.createdAt,
          });
        },
        `Turn ${turn.id} already exists`,
        { id: turn.id },
      );
    },
  };
};
