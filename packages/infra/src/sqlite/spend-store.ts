import { SpendEntrySchema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { SpendStore } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const RowSchema = z.object({
  id: z.string(),
  at: z.string(),
  provider: z.string(),
  model: z.string(),
  endpoint: z.string(),
  request_id: z.string(),
  job_id: z.string(),
  kind: z.string(),
  frame_id: z.string().nullable(),
  units: z.number().nullable(),
  unit_price: z.number().nullable(),
  currency: z.string(),
  amount: z.number(),
  state: z.string(),
});

const COLUMNS =
  'id, at, provider, model, endpoint, request_id, job_id, kind, frame_id, units, unit_price, currency, amount, state';

/**
 * core's `SpendStore` over the `spend_entries` table: the record of the paid calls of the cloud models (frames of image models and calls of
 * the assistant, told apart by `kind`). It only appends (a request id already held is ignored), and the table refuses any change or delete
 * itself; nothing here updates or removes a row.
 */
export const makeSqliteSpend = (db: DatabaseSync): SpendStore => {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO spend_entries (${COLUMNS})
     VALUES (:id, :at, :provider, :model, :endpoint, :requestId, :jobId, :kind, :frameId, :units, :unitPrice, :currency, :amount, :state)`,
  );
  const between = db.prepare(
    `SELECT ${COLUMNS} FROM spend_entries WHERE at >= ? AND at < ? ORDER BY at DESC, rowid DESC`,
  );
  const sum = db.prepare(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM spend_entries WHERE at >= ? AND at < ?',
  );
  const sumOfKind = db.prepare(
    'SELECT COALESCE(SUM(amount), 0) AS total FROM spend_entries WHERE at >= ? AND at < ? AND kind = ?',
  );
  return {
    append: (entry) => {
      writeOrThrow(
        () => {
          insert.run({
            id: entry.id,
            at: entry.at,
            provider: entry.provider,
            model: entry.model,
            endpoint: entry.endpoint,
            requestId: entry.requestId,
            jobId: entry.jobId,
            kind: entry.kind ?? 'image',
            frameId: entry.frameId ?? null,
            units: entry.units ?? null,
            unitPrice: entry.unitPrice ?? null,
            currency: entry.currency,
            amount: entry.amount,
            state: entry.state,
          });
        },
        `Spend entry ${entry.id} already exists`,
        { id: entry.id },
      );
    },
    between: (from, to) =>
      between.all(from, to).map((raw) => {
        const row = RowSchema.parse(raw);
        return SpendEntrySchema.parse({
          id: row.id,
          at: row.at,
          provider: row.provider,
          model: row.model,
          endpoint: row.endpoint,
          requestId: row.request_id,
          jobId: row.job_id,
          kind: row.kind,
          frameId: row.frame_id ?? undefined,
          units: row.units ?? undefined,
          unitPrice: row.unit_price ?? undefined,
          currency: row.currency,
          amount: row.amount,
          state: row.state,
        });
      }),
    sumBetween: (from, to, kind) =>
      z
        .object({ total: z.number() })
        .parse(kind === undefined ? sum.get(from, to) : sumOfKind.get(from, to, kind)).total,
  };
};
