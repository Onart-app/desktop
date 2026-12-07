import {
  ErrorCodeSchema,
  parseCallHeader,
  cleanAgentName,
  callHeader,
  isUserClient,
  TurnIdSchema,
} from '@onart/contracts';
import { randomUUID } from 'node:crypto';

import { callerIn } from './remote-guard.ts';

import type { RpcCaller } from './remote-guard.ts';
import type { AgentOutcome, TurnId } from '@onart/contracts';
import type { AgentCallEntry, Clock, RecordAgentCall } from '@onart/core';
import type { Logger } from 'pino';

/** What {@link agentLog} needs. */
export interface AgentLogDeps {
  readonly record: RecordAgentCall;
  readonly clock: Clock;
  readonly log: Logger;
  /** Makes the id of a call that sent none; a random UUID. */
  readonly newId?: (() => string) | undefined;
}

/** The procedures never logged: the live stream (it ends with the connection) and the section's own reads. */
const isUnlogged = (procedure: string): boolean =>
  procedure === 'events' || procedure.startsWith('agent.');

/** What the log needs to know about the call a procedure belongs to. */
interface Subject {
  readonly id: string;
  readonly channel: AgentCallEntry['channel'];
  readonly agent: string;
  readonly action: string;
}

/**
 * The call a procedure belongs to, or `undefined` for one that is not logged. A valid `x-onart-call` names the call, its
 * channel and its action; the author is `x-onart-agent`, else the client name. Without it, any client but the studio's own
 * is a REST caller and is logged as `cli`, one row per procedure, with the client name and the procedure.
 */
const subjectOf = (
  caller: RpcCaller,
  procedure: string,
  newId: () => string,
): Subject | undefined => {
  const parsed = parseCallHeader(caller.call);
  const named = cleanAgentName(caller.agent);
  if (parsed !== undefined) {
    return {
      id: callHeader(parsed),
      channel: parsed.channel,
      agent: named ?? caller.client ?? parsed.channel,
      action: parsed.action,
    };
  }
  if (caller.client === undefined || isUserClient(caller.client)) {
    return undefined;
  }
  return {
    id: `cli:${procedure}:${newId()}`,
    channel: 'cli',
    agent: named ?? caller.client,
    action: procedure,
  };
};

/**
 * The call a command names for its own report: `x-onart-call` must be valid; the author is `x-onart-agent`,
 * else the client name, as {@link subjectOf} reads them. `undefined` for a request that names no call.
 */
export const reportedCallOf = (
  caller: RpcCaller,
): { id: string; channel: AgentCallEntry['channel']; agent: string } | undefined => {
  const parsed = parseCallHeader(caller.call);
  return parsed === undefined
    ? undefined
    : {
        id: callHeader(parsed),
        channel: parsed.channel,
        agent: cleanAgentName(caller.agent) ?? caller.client ?? parsed.channel,
      };
};

/** The code an error leaves the call with: ours as it is, oRPC's input check as `INVALID_INPUT`, the rest `INTERNAL`. */
const outcomeOfError = (error: unknown): AgentOutcome => {
  const code = (error as { code?: unknown } | null)?.code;
  const ours = ErrorCodeSchema.safeParse(code);
  if (ours.success) {
    return ours.data;
  }
  return code === 'BAD_REQUEST' ? 'INVALID_INPUT' : 'INTERNAL';
};

/** The turn a procedure's answer made (`generate.submit`, `postprocess.run`): its `turnId`, when it has one. */
const turnOf = (output: unknown): TurnId | null => {
  const turnId = (output as { turnId?: unknown } | null)?.turnId;
  const parsed = TurnIdSchema.safeParse(turnId);
  return parsed.success ? parsed.data : null;
};

/**
 * The call log's interceptor: wraps each procedure call and upserts one row per agent call (`RecordAgentCall`)
 * from the `x-onart-call`, `x-onart-agent` and client headers, after the procedure answered. It never changes the answer,
 * the error or its timing beyond the clock reads, and a log that fails is a `warn`, never the call's failure. It runs inside the
 * error mapper and outside the remote guard, so a refused PC-only call is logged with its `FORBIDDEN`. The row never holds
 * input: no prompt text is read at all.
 */
export const agentLog =
  ({ record, clock, log, newId = randomUUID }: AgentLogDeps) =>
  async <T>(options: {
    path: readonly string[];
    context: unknown;
    next: () => Promise<T>;
  }): Promise<T> => {
    const procedure = options.path.join('.');
    const subject = isUnlogged(procedure)
      ? undefined
      : subjectOf(callerIn(options.context), procedure, newId);
    if (subject === undefined) {
      return options.next();
    }
    const startedAt = clock.now().toISOString();
    let outcome: AgentOutcome = 'ok';
    let turnId: TurnId | null = null;
    try {
      const output = await options.next();
      turnId = turnOf(output);
      return output;
    } catch (error) {
      outcome = outcomeOfError(error);
      throw error;
    } finally {
      try {
        record({ ...subject, startedAt, endedAt: clock.now().toISOString(), outcome, turnId });
      } catch (error) {
        log.warn({ err: error, procedure }, 'cannot write the agent call log');
      }
    }
  };
