import type { AgentCallRepository } from './ports.ts';
import type { AgentCallsInput, AgentCallsResult } from '@onart/contracts';

/** `agent.calls`. */
export type ListAgentCalls = (input: AgentCallsInput) => AgentCallsResult;

/**
 * `agent.calls`: a page of the call log, newest first, and whether older rows remain (it reads one row more than the page
 * to know). `input.limit` is the contract's (default 50, at most 100).
 */
export const makeListAgentCalls =
  ({ calls }: { readonly calls: AgentCallRepository }): ListAgentCalls =>
  ({ before, limit = 50 }) => {
    const rows = calls.list({ before, limit: limit + 1 });
    return { calls: rows.slice(0, limit), more: rows.length > limit };
  };
