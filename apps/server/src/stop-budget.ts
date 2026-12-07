import { setTimeout as delay } from 'node:timers/promises';

/**
 * How long shutdown waits for the engines, the llama-server and the MCP server to stop together. It is the
 * sum of the engine's own waits in the launcher's `STOP_GRACE_MS` comment — socket close 3 s, stdin wait 10 s, two verified
 * kills 6 s, exit wait 5 s — so a stop that goes right never meets it. A PowerShell call that hangs (its timeout is longer
 * than the whole grace) is what it cuts off: the studio then goes on to close the database and exit inside the 45 s grace, and
 * the process records stay on disk for the next start to reap by their facts.
 */
export const PROCESS_STOP_MS = 24_000;

/** What {@link stopWithin} found. */
export interface StopOutcome {
  /** The stops that failed (a rejection), in the order given. */
  readonly failures: readonly unknown[];
  /** True when the budget ran out before every stop had finished. */
  readonly late: boolean;
}

/**
 * Waits for `stops` (all of them, whatever they come to) for at most `ms`. A stop that fails is collected; a stop still running
 * when the time is up is left running — the caller goes on and says so — and its later failure is swallowed here, so it is never
 * an unhandled rejection. The timer holds no process open.
 */
export async function stopWithin(
  stops: readonly Promise<unknown>[],
  ms: number,
): Promise<StopOutcome> {
  const failures: unknown[] = [];
  const settled = Promise.allSettled(stops).then((results) => {
    for (const result of results) {
      if (result.status === 'rejected') {
        failures.push(result.reason);
      }
    }
    return 'done' as const;
  });
  const timer = new AbortController();
  const outcome = await Promise.race([
    settled,
    delay(ms, 'late' as const, { ref: false, signal: timer.signal }).catch(() => 'done' as const),
  ]);
  timer.abort();
  return { failures: [...failures], late: outcome === 'late' };
}
