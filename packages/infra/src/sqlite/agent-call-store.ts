import { AgentCallSchema, AppError } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { AgentCall } from '@onart/contracts';
import type { AgentCallRepository } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const RowSchema = z.object({
  seq: z.int().positive(),
  id: z.string(),
  started_at: z.string(),
  ended_at: z.string(),
  channel: z.string(),
  agent: z.string(),
  action: z.string(),
  procedures: z.int(),
  outcome: z.string(),
  duration_ms: z.int(),
  turn_id: z.string().nullable(),
});

/** A row as the contract shapes it; a row that no longer parses (a newer writer's channel or outcome) is skipped, not fatal. */
const callOf = (raw: unknown): AgentCall | undefined => {
  const row = RowSchema.parse(raw);
  const call = AgentCallSchema.safeParse({
    seq: row.seq,
    id: row.id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    channel: row.channel,
    agent: row.agent,
    action: row.action,
    procedures: row.procedures,
    outcome: row.outcome,
    durationMs: row.duration_ms,
    turnId: row.turn_id,
  });
  return call.success ? call.data : undefined;
};

const COLUMNS =
  'seq, id, started_at, ended_at, channel, agent, action, procedures, outcome, duration_ms, turn_id';

/**
 * core's `AgentCallRepository` over the `agent_calls` table (migration 013): one row per call id. `insert` returns the row
 * with its `seq`, `update` rewrites the fields a later procedure changes (end, count, outcome, duration, turn), `list` pages
 * newest first by `seq`, and `prune` keeps the newest rows of the last days. Never stores prompt text: the table has none.
 */
export const makeSqliteAgentCalls = (db: DatabaseSync): AgentCallRepository => {
  const find = db.prepare(`SELECT ${COLUMNS} FROM agent_calls WHERE id = ?`);
  const insert = db.prepare(
    `INSERT INTO agent_calls (id, started_at, ended_at, channel, agent, action, procedures, outcome, duration_ms, turn_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const update = db.prepare(
    'UPDATE agent_calls SET ended_at = ?, procedures = ?, outcome = ?, duration_ms = ?, turn_id = ? WHERE id = ?',
  );
  const newest = db.prepare(`SELECT ${COLUMNS} FROM agent_calls ORDER BY seq DESC LIMIT ?`);
  const before = db.prepare(
    `SELECT ${COLUMNS} FROM agent_calls WHERE seq < ? ORDER BY seq DESC LIMIT ?`,
  );
  const pruneOld = db.prepare('DELETE FROM agent_calls WHERE started_at < ?');
  const pruneSurplus = db.prepare(
    'DELETE FROM agent_calls WHERE seq NOT IN (SELECT seq FROM agent_calls ORDER BY seq DESC LIMIT ?)',
  );
  return {
    find: (id) => {
      const raw = find.get(id);
      return raw === undefined ? undefined : callOf(raw);
    },
    insert: (row) => {
      writeOrThrow(
        () => {
          insert.run(
            row.id,
            row.startedAt,
            row.endedAt,
            row.channel,
            row.agent,
            row.action,
            row.procedures,
            row.outcome,
            row.durationMs,
            row.turnId,
          );
        },
        `The call ${row.id} is already in the log`,
        { id: row.id },
      );
      const stored = callOf(find.get(row.id));
      if (stored === undefined) {
        throw new AppError('INTERNAL', `The call ${row.id} was not read back`, {
          details: { id: row.id },
        });
      }
      return stored;
    },
    update: (row) => {
      update.run(row.endedAt, row.procedures, row.outcome, row.durationMs, row.turnId, row.id);
    },
    list: ({ before: cursor, limit }) =>
      (cursor === undefined ? newest.all(limit) : before.all(cursor, limit))
        .map(callOf)
        .filter((call) => call !== undefined),
    prune: ({ rows, notBefore }) => {
      pruneOld.run(notBefore);
      pruneSurplus.run(rows);
    },
  };
};
