import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { monthOf } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { makeSqliteSpend } from './spend-store.ts';

import type { SpendEntry } from '@onart/contracts';
import type { Clock } from '@onart/core';
import type { StudioDatabase } from './open-database.ts';

const clock: Clock = { now: () => new Date('2026-10-19T12:00:00.000Z') };

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-spend-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const entry = (n: number, over: Partial<SpendEntry> = {}): SpendEntry => ({
  id: `spn_${String(n)}`,
  at: new Date(2026, 9, 10, 12, n).toISOString(),
  provider: 'fal',
  model: 'fal-flux-1-dev',
  endpoint: 'fal-ai/flux/dev',
  requestId: `req-${String(n)}`,
  jobId: 'job_0000000001',
  currency: 'USD',
  amount: 0.025,
  state: 'charged',
  ...over,
});

describe('the spend record', () => {
  it('counts `charged` and `maybe` entries of the month alike, and leaves out another month', () => {
    const spend = makeSqliteSpend(database.db);
    spend.append(entry(1));
    spend.append(entry(2, { state: 'maybe' }));
    spend.append(entry(3, { at: new Date(2026, 8, 30, 23, 0).toISOString() }));
    const { from, to } = monthOf(new Date(2026, 9, 19));

    expect(spend.sumBetween(from, to)).toBeCloseTo(0.05, 6);
    expect(spend.between(from, to).map((one) => [one.requestId, one.state])).toEqual([
      ['req-2', 'maybe'],
      ['req-1', 'charged'],
    ]);
  });

  it('writes a provider request id once, and refuses every change or delete of an entry', () => {
    const spend = makeSqliteSpend(database.db);
    spend.append(entry(1));
    spend.append(entry(2, { requestId: 'req-1', amount: 9 }));
    const { from, to } = monthOf(new Date(2026, 9, 19));

    expect(spend.between(from, to)).toHaveLength(1);
    expect(() => {
      database.db.exec("UPDATE spend_entries SET amount = 0 WHERE id = 'spn_1'");
    }).toThrow(/never changed/);
    expect(() => {
      database.db.exec('DELETE FROM spend_entries');
    }).toThrow(/never deleted/);
    expect(spend.sumBetween(from, to)).toBeCloseTo(0.025, 6);
  });

  it('keeps an assistant call as a row of the same record, summed apart from the images', () => {
    const spend = makeSqliteSpend(database.db);
    spend.append(entry(1));
    spend.append(
      entry(2, {
        kind: 'assistant',
        jobId: 'llm_0000000001',
        provider: 'openrouter.ai',
        amount: 0.004,
      }),
    );
    const { from, to } = monthOf(new Date(2026, 9, 19));

    expect(spend.sumBetween(from, to, 'image')).toBeCloseTo(0.025, 6);
    expect(spend.sumBetween(from, to, 'assistant')).toBeCloseTo(0.004, 6);
    expect(spend.sumBetween(from, to)).toBeCloseTo(0.029, 6);
    expect(spend.between(from, to).map((one) => [one.requestId, one.kind])).toEqual([
      ['req-2', 'assistant'],
      ['req-1', 'image'],
    ]);
  });
});
