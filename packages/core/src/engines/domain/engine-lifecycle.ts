import { AppError, isReservedPort } from '@onart/contracts';

import type { EngineState } from '@onart/contracts';

/** `launch.py` refused to start (bad arguments, a reserved port, C:, missing files): no restart. */
export const EXIT_REFUSED = 2;
/** `launch.py`'s watchdog saw stdin close and ended the process (Windows TerminateProcess). */
export const EXIT_STDIN_CLOSED = 15;

/** How many ports the engine may walk from its first one (9241…9249 by default). */
export const ENGINE_PORT_SPAN = 9;

/**
 * What moves the supervisor between states:
 * `stopped|failed --start--> starting --ready--> ready`, `starting|ready --stop--> stopping
 * --exited--> stopped`, `starting|ready --crashed--> failed` (also a refusal).
 */
export type LifecycleEvent = 'start' | 'ready' | 'stop' | 'exited' | 'crashed';

const TRANSITIONS: Record<LifecycleEvent, Partial<Record<EngineState, EngineState>>> = {
  start: { stopped: 'starting', failed: 'starting' },
  ready: { starting: 'ready' },
  stop: { starting: 'stopping', ready: 'stopping', failed: 'stopping' },
  exited: { stopping: 'stopped' },
  crashed: { starting: 'failed', ready: 'failed' },
};

/**
 * The next supervisor state. An event the state does not accept is a bug in the caller,
 * not a runtime condition: it throws `INTERNAL`.
 */
export const nextEngineState = (state: EngineState, event: LifecycleEvent): EngineState => {
  const next = TRANSITIONS[event][state];
  if (next === undefined) {
    throw new AppError('INTERNAL', `engine supervisor: "${event}" is not allowed in "${state}"`);
  }
  return next;
};

/**
 * The ports the engine may take, in order: `first` and the next ones up to
 * `ENGINE_PORT_SPAN` in all, without the reserved range (contracts' `isReservedPort`: 9223–9232).
 */
export const enginePortCandidates = (first: number): number[] =>
  Array.from({ length: ENGINE_PORT_SPAN }, (_, index) => first + index).filter(
    (port) => !isReservedPort(port),
  );

/** How many crashes the supervisor restarts within a window, and the first back-off. */
export interface RestartPolicy {
  readonly maxRestarts: number;
  readonly windowMs: number;
  readonly backoffMs: number;
}

/** Three restarts in ten minutes, starting one second after the crash, doubling. */
export const DEFAULT_RESTART_POLICY: RestartPolicy = {
  maxRestarts: 3,
  windowMs: 10 * 60_000,
  backoffMs: 1000,
};

/** What to do after the engine process ended on its own (not through `stop`). */
export type ExitDecision =
  | { readonly action: 'refused' }
  | { readonly action: 'restart'; readonly delayMs: number }
  | { readonly action: 'give-up'; readonly restarts: number };

/**
 * Decides after an unexpected exit: code 2 is a refusal (restarting would only repeat it);
 * any other exit restarts with a doubling back-off until `maxRestarts` restarts fell within
 * `windowMs`. `recentRestarts` are the epoch-ms times of earlier restarts.
 */
export const decideAfterExit = (
  code: number | null,
  recentRestarts: readonly number[],
  now: number,
  policy: RestartPolicy = DEFAULT_RESTART_POLICY,
): ExitDecision => {
  if (code === EXIT_REFUSED) {
    return { action: 'refused' };
  }
  const inWindow = recentRestarts.filter((at) => now - at < policy.windowMs).length;
  if (inWindow >= policy.maxRestarts) {
    return { action: 'give-up', restarts: inWindow };
  }
  return { action: 'restart', delayMs: policy.backoffMs * 2 ** inWindow };
};
