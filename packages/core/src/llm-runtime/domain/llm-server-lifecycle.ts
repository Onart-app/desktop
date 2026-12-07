import type { LlmServerStatus } from '@onart/contracts';

// The states of the studio's llama-server and the clock rules around them: pure, so
// the supervisor only does the I/O. `stopped → (waiting) → starting → ready`; `starting → failed`; `ready → stopping`
// on an unload or an idle stop, `stopping → stopped` once the process is gone; a crash is `→ stopped`, and nothing
// starts it again by itself; `failed` is sticky until a user's change, `llm.restart` or «Спробувати знову».
// `no-model` and `no-engine` are static: nothing to start.

/** The state of the server. */
export type LlmServerState = LlmServerStatus['state'];

/** What moves the server between states. */
export type LlmServerEvent =
  /** A start is queued for the GPU lane. */
  | 'queue'
  /** The process was spawned. */
  | 'spawn'
  /** `/health` answered 200. */
  | 'ready'
  /** The start did not work, or the crashes ran out. */
  | 'fail'
  /** The server ended: a crash, or the process exited by itself. */
  | 'exit'
  /** The studio ends it: an unload begins (`stopping`), or a start was cancelled. No failure. */
  | 'halt'
  /** The studio ended it, or a start was cancelled: no failure. */
  | 'stop'
  /** A change, a retry: a sticky `failed` or a static state is left. */
  | 'reset'
  /** Nothing is picked, or the picked file is gone. */
  | 'no-model'
  /** `llama-server.exe` is missing. */
  | 'no-engine';

const TRANSITIONS: Readonly<
  Record<LlmServerState, Readonly<Partial<Record<LlmServerEvent, LlmServerState>>>>
> = {
  stopped: {
    queue: 'waiting',
    spawn: 'starting',
    fail: 'failed',
    'no-model': 'no-model',
    'no-engine': 'no-engine',
  },
  waiting: {
    spawn: 'starting',
    stop: 'stopped',
    fail: 'failed',
    'no-model': 'no-model',
    'no-engine': 'no-engine',
  },
  starting: { ready: 'ready', fail: 'failed', stop: 'stopped', exit: 'stopped' },
  ready: { exit: 'stopped', halt: 'stopping', stop: 'stopped', spawn: 'starting', fail: 'failed' },
  stopping: { exit: 'stopped', stop: 'stopped' },
  failed: { reset: 'stopped', queue: 'waiting' },
  'no-model': { reset: 'stopped', 'no-engine': 'no-engine', queue: 'waiting' },
  'no-engine': { reset: 'stopped', 'no-model': 'no-model' },
};

/** The state after `event`; an event the state does not know leaves it as it is. */
export function nextServerState(state: LlmServerState, event: LlmServerEvent): LlmServerState {
  return TRANSITIONS[state][event] ?? state;
}

/** Crashes of a ready server in this window, this many, make the failure sticky. */
export const CRASH_LIMIT = 3;
/** The window the crashes are counted in. */
export const CRASH_WINDOW_MS = 10 * 60_000;

/** The crashes still inside the window after one more at `nowMs`, and whether that is the one too many. */
export function recordCrash(
  crashes: readonly number[],
  nowMs: number,
): { readonly crashes: readonly number[]; readonly tooMany: boolean } {
  const recent = [...crashes.filter((at) => nowMs - at < CRASH_WINDOW_MS), nowMs];
  return { crashes: recent, tooMany: recent.length >= CRASH_LIMIT };
}

const GIB = 1024 ** 3;

/** How long a start may take before `/health` answers 200: 30 s plus 10 s per GiB of the files it loads. */
export function readyTimeoutMs(loadedBytes: number): number {
  return Math.ceil(30_000 + 10_000 * (loadedBytes / GIB));
}

/** How often `/health` is asked while the model loads. */
export const HEALTH_POLL_MS = 250;
