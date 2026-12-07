import { AGENT_CALLS_KEEP } from '@onart/contracts';

import type { AgentCall, AgentChannel, AgentOutcome, TurnId } from '@onart/contracts';

/** One procedure call of an agent, as the HTTP layer saw it. */
export interface AgentCallEntry {
  /** The call's id: the `x-onart-call` value, or one the studio made for a call that sent none. */
  readonly id: string;
  readonly channel: AgentChannel;
  readonly agent: string;
  readonly action: string;
  /** When this procedure began and ended (UTC ISO-8601, ms). */
  readonly startedAt: string;
  readonly endedAt: string;
  readonly outcome: AgentOutcome;
  /** The turn this procedure made, when it made one. */
  readonly turnId: TurnId | null;
}

/** A new row from its first procedure. */
export const firstCall = (entry: AgentCallEntry): Omit<AgentCall, 'seq'> => ({
  id: entry.id,
  startedAt: entry.startedAt,
  endedAt: entry.endedAt,
  channel: entry.channel,
  agent: entry.agent,
  action: entry.action,
  procedures: 1,
  outcome: entry.outcome,
  durationMs: Math.max(0, Date.parse(entry.endedAt) - Date.parse(entry.startedAt)),
  turnId: entry.turnId,
});

/**
 * The row after one more procedure of the same call: the count grows, the end and the duration follow the latest procedure,
 * the outcome is the latest one's, and a turn once made stays (a later poll makes none). Who and what the call is never
 * changes: the first procedure named them.
 */
export const mergeCall = (row: AgentCall, entry: AgentCallEntry): AgentCall => {
  const endedAt = entry.endedAt > row.endedAt ? entry.endedAt : row.endedAt;
  return {
    ...row,
    endedAt,
    procedures: row.procedures + 1,
    outcome: entry.outcome,
    durationMs: Math.max(0, Date.parse(endedAt) - Date.parse(row.startedAt)),
    turnId: row.turnId ?? entry.turnId,
  };
};

/** Whether a merge is news for the live event: a new outcome, or a turn the row did not have. */
export const isNewsAbout = (before: AgentCall, after: AgentCall): boolean =>
  before.outcome !== after.outcome || before.turnId !== after.turnId;

/** The oldest `startedAt` the log keeps at `now`: `AGENT_CALLS_KEEP.days` back. */
export const keepNotBefore = (now: Date): string =>
  new Date(now.getTime() - AGENT_CALLS_KEEP.days * 86_400_000).toISOString();
