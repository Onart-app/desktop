import { AGENT_CALLS_KEEP } from '@onart/contracts';

import { firstCall, isNewsAbout, keepNotBefore, mergeCall } from '../domain/agent-call.ts';

import type { Clock } from '../../system/index.ts';
import type { AgentCallEntry } from '../domain/agent-call.ts';
import type { AgentCallRepository } from './ports.ts';
import type { AgentCall } from '@onart/contracts';

/** What `makeRecordAgentCall` needs. */
export interface RecordAgentCallDeps {
  readonly calls: AgentCallRepository;
  readonly clock: Clock;
  /** A row was added, or its outcome or turn changed: the `agent.call` event. A poll that changes neither stays quiet. */
  readonly onNews: (call: AgentCall) => void;
  /** Makes the id of a row for a call whose id another channel or agent already holds; a random UUID. */
  readonly newId?: (() => string) | undefined;
}

/** Records one procedure call into its agent call's row. */
export type RecordAgentCall = (entry: AgentCallEntry) => AgentCall;

/**
 * The call log's one writer: one row per call id, however many procedures the call makes (a `onart run --wait`
 * that polls is one row). The first procedure inserts the row and prunes the log to the newest `AGENT_CALLS_KEEP.rows` rows
 * of the last `AGENT_CALLS_KEEP.days` days; the next ones merge into it. A procedure whose id is a row's but whose channel or
 * agent differs is another caller's: it gets a row of its own under a fresh id. Never takes prompt text: an entry has none.
 */
export const makeRecordAgentCall =
  ({
    calls,
    clock,
    onNews,
    newId = () => globalThis.crypto.randomUUID(),
  }: RecordAgentCallDeps): RecordAgentCall =>
  (entry) => {
    const found = calls.find(entry.id);
    // a reused id from another channel or agent is someone else's call: it gets its own row
    const foreign =
      found !== undefined && (found.channel !== entry.channel || found.agent !== entry.agent);
    const row = foreign ? undefined : found;
    if (row === undefined) {
      const own = foreign ? { ...entry, id: `${entry.channel}:${entry.action}:${newId()}` } : entry;
      const inserted = calls.insert(firstCall(own));
      calls.prune({ rows: AGENT_CALLS_KEEP.rows, notBefore: keepNotBefore(clock.now()) });
      onNews(inserted);
      return inserted;
    }
    const merged = mergeCall(row, entry);
    calls.update(merged);
    if (isNewsAbout(row, merged)) {
      onNews(merged);
    }
    return merged;
  };

/** What a command tells the studio about its own end: which call, who, and the failure the studio did not see. */
export interface AgentCallReport {
  readonly id: string;
  readonly channel: AgentCall['channel'];
  readonly agent: string;
  readonly outcome: Exclude<AgentCall['outcome'], 'ok'>;
}

/** Records the failure of a call on the client's side; false when the log changed nothing. */
export type ReportAgentCall = (report: AgentCallReport) => boolean;

/**
 * Corrects the log for a call that failed on the client's side: the studio saw every procedure answer `ok`, but the
 * command itself failed (a job that failed while `--wait` watched it, an answer outside the contract), so its row reads «ок».
 * The report changes only the row of the same call, channel and agent whose outcome is still `ok`: it never counts as a
 * procedure, never overwrites an error the studio logged, and a report for a call with no row (a command that failed before it
 * asked anything) records nothing. `onNews` hears the changed outcome.
 */
export const makeReportAgentCall =
  ({ calls, onNews }: Pick<RecordAgentCallDeps, 'calls' | 'onNews'>): ReportAgentCall =>
  ({ id, channel, agent, outcome }) => {
    const row = calls.find(id);
    if (row?.channel !== channel || row.agent !== agent || row.outcome !== 'ok') {
      return false;
    }
    const next: AgentCall = { ...row, outcome };
    calls.update(next);
    onNews(next);
    return true;
  };
