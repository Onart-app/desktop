import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSqliteAgentCalls } from './agent-call-store.ts';
import { openStudioDatabase } from './open-database.ts';

import type { StudioDatabase } from './open-database.ts';
import type { AgentCall } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-19T12:00:00.000Z') };

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-agent-calls-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const row = (n: number, over: Partial<Omit<AgentCall, 'seq'>> = {}): Omit<AgentCall, 'seq'> => ({
  id: `cli:run:call-${String(n).padStart(8, '0')}`,
  startedAt: `2026-10-19T10:00:${String(n).padStart(2, '0')}.000Z`,
  endedAt: `2026-10-19T10:00:${String(n).padStart(2, '0')}.500Z`,
  channel: 'cli',
  agent: 'agent:Onart',
  action: 'run',
  procedures: 1,
  outcome: 'ok',
  durationMs: 500,
  turnId: null,
  ...over,
});

describe('makeSqliteAgentCalls', () => {
  it('applies migration 013 and starts empty', () => {
    expect(database.applied).toContain('013-agent-calls');
    expect(makeSqliteAgentCalls(database.db).list({ limit: 10 })).toEqual([]);
  });

  it('inserts a row with the next seq and finds it by id', () => {
    const calls = makeSqliteAgentCalls(database.db);
    const first = calls.insert(row(1));
    const second = calls.insert(row(2, { channel: 'mcp', turnId: 'trn_0123456789' }));
    expect([first.seq, second.seq]).toEqual([1, 2]);
    expect(calls.find(second.id)).toEqual(second);
    expect(second).toMatchObject({ channel: 'mcp', turnId: 'trn_0123456789' });
    expect(calls.find('cli:run:nope-0000000')).toBeUndefined();
  });

  it('refuses a second row with the same id as a CONFLICT', () => {
    const calls = makeSqliteAgentCalls(database.db);
    calls.insert(row(1));
    expect(() => calls.insert(row(1))).toThrow(/already in the log/);
  });

  it('updates the fields a later procedure changes and keeps who, what and when it began', () => {
    const calls = makeSqliteAgentCalls(database.db);
    const first = calls.insert(row(1));
    calls.update({
      ...first,
      endedAt: '2026-10-19T10:00:09.000Z',
      procedures: 4,
      outcome: 'GPU_BUSY',
      durationMs: 8000,
      turnId: 'trn_0123456789',
      agent: 'changed?',
    });
    expect(calls.find(first.id)).toEqual({
      ...first,
      endedAt: '2026-10-19T10:00:09.000Z',
      procedures: 4,
      outcome: 'GPU_BUSY',
      durationMs: 8000,
      turnId: 'trn_0123456789',
    });
  });

  it('lists newest first and pages by seq', () => {
    const calls = makeSqliteAgentCalls(database.db);
    for (let n = 1; n <= 5; n += 1) {
      calls.insert(row(n));
    }
    expect(calls.list({ limit: 2 }).map((call) => call.seq)).toEqual([5, 4]);
    expect(calls.list({ before: 4, limit: 10 }).map((call) => call.seq)).toEqual([3, 2, 1]);
    expect(calls.list({ before: 1, limit: 10 })).toEqual([]);
  });

  it('prunes by age and then to the newest rows', () => {
    const calls = makeSqliteAgentCalls(database.db);
    calls.insert(row(1, { startedAt: '2026-09-01T00:00:00.000Z' }));
    for (let n = 2; n <= 6; n += 1) {
      calls.insert(row(n));
    }
    calls.prune({ rows: 3, notBefore: '2026-09-19T12:00:00.000Z' });
    expect(calls.list({ limit: 10 }).map((call) => call.seq)).toEqual([6, 5, 4]);
    // pruning does not reuse a seq
    expect(calls.insert(row(7)).seq).toBe(7);
  });

  it('skips a row it cannot read (a newer writer’s channel) instead of failing the page', () => {
    const calls = makeSqliteAgentCalls(database.db);
    calls.insert(row(1));
    database.db.exec(
      `INSERT INTO agent_calls (id, started_at, ended_at, channel, agent, action, procedures, outcome, duration_ms)
       VALUES ('cli:x:zzzzzzzz', '2026-10-19T10:00:30.000Z', '2026-10-19T10:00:30.000Z', 'cli', 'a', 'x', 1, 'MYSTERY_CODE', 0)`,
    );
    expect(calls.list({ limit: 10 }).map((call) => call.seq)).toEqual([1]);
  });
});
