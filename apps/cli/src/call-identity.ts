import { randomUUID } from 'node:crypto';

import { callHeader, cleanAgentName } from '@onart/contracts';

import type { AgentChannel } from '@onart/contracts';

/**
 * Who is calling and which agent call this is, as the headers of every studio request: `agent` is the
 * `x-onart-agent` value (the author's name), `call` the `x-onart-call` value (`<channel>:<action>:<uuid>`). The studio
 * logs one row per `call` value, so every request of one command run or one tool call carries the same identity.
 */
export interface CallIdentity {
  /** The author's name as the log keeps it ({@link cleanAgentName}); absent: the log falls back to the client name. */
  readonly agent?: string;
  readonly call: string;
}

/** The longest action the call header holds (`CALL_HEADER_PATTERN` in contracts). */
const ACTION_MAX = 64;

/**
 * An action name the call header accepts: letters, digits, `.`, `_`, `-`, starting with a letter, at most 64.
 * Anything else becomes `-`; a name that does not start with a letter gets an `x` in front; nothing left is `call`.
 */
export function actionName(raw: string): string {
  const safe = raw.replaceAll(/[^A-Za-z0-9._-]/g, '-');
  const named = /^[A-Za-z]/.test(safe) ? safe : `x${safe}`;
  return (named === 'x' ? 'call' : named).slice(0, ACTION_MAX);
}

/**
 * The identity of one agent call: its `channel` (`cli` for a `onart` command, `mcp` for a tool), `action` (the command path or the
 * tool and its action), the author's name `agent` and a fresh id unless `id` is given (tests).
 */
export function callIdentity(
  channel: AgentChannel,
  action: string,
  agent?: string,
  id: string = randomUUID(),
): CallIdentity {
  const name = cleanAgentName(agent);
  return {
    ...(name !== undefined && { agent: name }),
    call: callHeader({ channel, action: actionName(action), uuid: id }),
  };
}
