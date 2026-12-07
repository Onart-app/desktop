import { describe, expect, it } from 'vitest';

import { AGENT_CALLS_KEEP } from '@onart/contracts';

import { makeFixedClock, makeMemoryAgentCalls } from '../../testing/index.ts';
import { makeListAgentCalls } from './list-agent-calls.ts';
import { makeRecordAgentCall } from './record-agent-call.ts';

import type { AgentCallEntry } from '../domain/agent-call.ts';
import type { AgentCall } from '@onart/contracts';

const T0 = Date.parse('2026-10-19T10:00:00.000Z');
const at = (ms: number): string => new Date(T0 + ms).toISOString();

const entry = (over: Partial<AgentCallEntry> = {}): AgentCallEntry => ({
  id: 'cli:run:0f8fad5b-d9cb-469f',
  channel: 'cli',
  agent: 'agent:Onart',
  action: 'run',
  startedAt: at(0),
  endedAt: at(40),
  outcome: 'ok',
  turnId: null,
  ...over,
});

const world = () => {
  const calls = makeMemoryAgentCalls();
  const news: AgentCall[] = [];
  const clock = makeFixedClock(at(60_000));
  const record = makeRecordAgentCall({ calls, clock, onNews: (call) => news.push(call) });
  return { calls, news, record, list: makeListAgentCalls({ calls }) };
};

describe('makeRecordAgentCall', () => {
  it('writes one row for the first procedure of a call and announces it', () => {
    const w = world();
    const row = w.record(entry());
    expect(row).toEqual({
      seq: 1,
      id: 'cli:run:0f8fad5b-d9cb-469f',
      startedAt: at(0),
      endedAt: at(40),
      channel: 'cli',
      agent: 'agent:Onart',
      action: 'run',
      procedures: 1,
      outcome: 'ok',
      durationMs: 40,
      turnId: null,
    });
    expect(w.news).toEqual([row]);
  });

  it('merges the polls of a `--wait` into one row: the count grows, the end follows, nothing is announced twice', () => {
    const w = world();
    w.record(entry({ turnId: 'trn_0123456789' }));
    w.record(entry({ startedAt: at(1000), endedAt: at(1030) }));
    const last = w.record(entry({ startedAt: at(2000), endedAt: at(2050) }));
    expect(w.calls.rows).toHaveLength(1);
    expect(last).toMatchObject({
      procedures: 3,
      startedAt: at(0),
      endedAt: at(2050),
      durationMs: 2050,
      turnId: 'trn_0123456789',
      outcome: 'ok',
    });
    expect(w.news).toHaveLength(1); // only the insert: later polls changed neither the outcome nor the turn
  });

  it('announces a change of outcome and a turn made later, and keeps the first author and action', () => {
    const w = world();
    w.record(entry());
    w.record(entry({ action: 'jobs', outcome: 'GPU_BUSY', endedAt: at(90) }));
    const done = w.record(entry({ turnId: 'trn_0123456789', endedAt: at(120) }));
    expect(done).toMatchObject({ agent: 'agent:Onart', action: 'run', outcome: 'ok' });
    expect(w.news.map((call) => [call.outcome, call.turnId])).toEqual([
      ['ok', null],
      ['GPU_BUSY', null],
      ['ok', 'trn_0123456789'],
    ]);
  });

  it('gives a reused call id from another channel or agent a row of its own, never merging into the first', () => {
    const calls = makeMemoryAgentCalls();
    const record = makeRecordAgentCall({
      calls,
      clock: makeFixedClock(at(60_000)),
      onNews: () => undefined,
      newId: () => 'fresh-id-0001',
    });
    record(entry());
    const byAgent = record(entry({ agent: 'someone else', startedAt: at(500), endedAt: at(530) }));
    const byChannel = record(entry({ channel: 'mcp', startedAt: at(900), endedAt: at(930) }));
    expect(calls.rows).toHaveLength(3);
    expect(calls.rows[0]).toMatchObject({ agent: 'agent:Onart', procedures: 1 });
    expect(byAgent).toMatchObject({
      id: 'cli:run:fresh-id-0001',
      agent: 'someone else',
      procedures: 1,
    });
    expect(byChannel).toMatchObject({ id: 'mcp:run:fresh-id-0001', channel: 'mcp', procedures: 1 });
  });

  it('keeps separate calls apart', () => {
    const w = world();
    w.record(entry({ id: 'cli:run:aaaaaaaa-1' }));
    w.record(
      entry({ id: 'mcp:generate.submit:bbbbbbbb-2', channel: 'mcp', action: 'generate.submit' }),
    );
    expect(w.calls.rows.map((row) => [row.channel, row.action])).toEqual([
      ['cli', 'run'],
      ['mcp', 'generate.submit'],
    ]);
  });

  it('prunes to the newest 2000 rows on insert', () => {
    const w = world();
    for (let n = 0; n < AGENT_CALLS_KEEP.rows + 5; n += 1) {
      w.record(
        entry({
          id: `cli:run:call-${String(n).padStart(8, '0')}`,
          startedAt: at(n),
          endedAt: at(n),
        }),
      );
    }
    expect(w.calls.rows).toHaveLength(AGENT_CALLS_KEEP.rows);
    expect(w.calls.rows[0]?.id).toBe('cli:run:call-00000005');
  });

  it('prunes rows older than 30 days on insert', () => {
    const w = world();
    const old = new Date(T0 - 31 * 86_400_000).toISOString();
    const fresh = new Date(T0 - 29 * 86_400_000).toISOString();
    w.record(entry({ id: 'cli:run:old-00000001', startedAt: old, endedAt: old }));
    w.record(entry({ id: 'cli:run:fresh-0000001', startedAt: fresh, endedAt: fresh }));
    w.record(entry({ id: 'cli:run:new-00000001' }));
    expect(w.calls.rows.map((row) => row.id)).toEqual([
      'cli:run:fresh-0000001',
      'cli:run:new-00000001',
    ]);
  });
});

describe('makeListAgentCalls', () => {
  it('answers newest first, pages by seq and says whether older rows remain', () => {
    const w = world();
    for (let n = 1; n <= 5; n += 1) {
      w.record(
        entry({
          id: `cli:run:call-${String(n).padStart(8, '0')}`,
          startedAt: at(n),
          endedAt: at(n),
        }),
      );
    }
    const first = w.list({ limit: 2 });
    expect(first.calls.map((call) => call.seq)).toEqual([5, 4]);
    expect(first.more).toBe(true);
    const next = w.list({ before: 4, limit: 2 });
    expect(next.calls.map((call) => call.seq)).toEqual([3, 2]);
    expect(next.more).toBe(true);
    const last = w.list({ before: 2, limit: 2 });
    expect(last.calls.map((call) => call.seq)).toEqual([1]);
    expect(last.more).toBe(false);
  });

  it('answers an empty log', () => {
    expect(world().list({ limit: 50 })).toEqual({ calls: [], more: false });
  });
});
