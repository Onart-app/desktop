import type { AgentMcpState } from '@onart/contracts';

// The states of the MCP server the studio supervises and the clock rules around them: pure, so the
// supervisor only does the I/O. `off → starting → listening`; `starting → failed`; `listening → starting` after a crash
// (it is restarted after a back-off); `failed` is sticky until the switch or the port changes.

/** What moves the server between states. */
export type McpEvent =
  /** The switch is on and a process was spawned (also after a crash: the restart is on its way). */
  | 'spawn'
  /** The port answers. */
  | 'listen'
  /** The start did not work, or the crashes ran out. */
  | 'fail'
  /** The switch went off, or the server was ended on purpose. */
  | 'stop';

const TRANSITIONS: Readonly<
  Record<AgentMcpState, Readonly<Partial<Record<McpEvent, AgentMcpState>>>>
> = {
  off: { spawn: 'starting', fail: 'failed' },
  starting: { listen: 'listening', fail: 'failed', stop: 'off', spawn: 'starting' },
  listening: { spawn: 'starting', fail: 'failed', stop: 'off' },
  failed: { spawn: 'starting', stop: 'off', fail: 'failed' },
};

/** The state after `event`; an event the state does not know leaves it as it is. */
export const nextMcpState = (state: AgentMcpState, event: McpEvent): AgentMcpState =>
  TRANSITIONS[state][event] ?? state;

/** Unplanned exits in this window, this many, make the failure sticky. */
export const MCP_CRASH_LIMIT = 3;
/** The window the exits are counted in. */
export const MCP_CRASH_WINDOW_MS = 10 * 60_000;

/** The exits still inside the window after one more at `nowMs`, and whether that is the one too many. */
export const recordMcpCrash = (
  crashes: readonly number[],
  nowMs: number,
): { readonly crashes: readonly number[]; readonly tooMany: boolean } => {
  const recent = [...crashes.filter((at) => nowMs - at < MCP_CRASH_WINDOW_MS), nowMs];
  return { crashes: recent, tooMany: recent.length >= MCP_CRASH_LIMIT };
};

/** How long to wait before the restart that follows the `count`th exit in the window: 1 s, 2 s, 4 s … at most 8 s. */
export const mcpBackoffMs = (count: number): number =>
  Math.min(1000 * 2 ** Math.max(0, count - 1), 8000);

/** How long the port gets to answer after the spawn. */
export const MCP_READY_TIMEOUT_MS = 15_000;
/** How often the port is asked while the server comes up. */
export const MCP_POLL_MS = 100;
/** How long a closed stdin gets to end the process before the verified kill. */
export const MCP_STDIN_GRACE_MS = 2000;
/** How long the process gets to go after the verified kill. */
export const MCP_KILL_WAIT_MS = 5000;
