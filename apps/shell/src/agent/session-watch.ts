/**
 * Keeps what the user's page said during his anonymous session out of the rings: the console ring and the
 * events ring hold console errors and addresses, and once the session ends the look routes open again. The shell gets no
 * signal of an end, so this polls `sessionLives` and wipes the rings on every answer «lives» and on the first «does not» after.
 */

/** How often the session is asked about; a session shorter than this leaves nothing the page said to a replay. */
const SESSION_POLL_MS = 1000;

/** The question and the watch that keeps it asked. */
export interface SessionWatch {
  /** `sessionLives`, wiping the rings when the answer is «lives» or just stopped being so. */
  readonly sessionLives: () => Promise<boolean>;
  /** Stops the polling. */
  stop(): void;
}

/**
 * Wraps `sessionLives` so that it wipes through `wipe`, and polls it every `intervalMs` (the timer does not hold the process).
 * A session already living when the watch starts is wiped on the first tick, before the door lets a read through.
 */
export const watchSession = (
  sessionLives: () => Promise<boolean>,
  wipe: () => void,
  intervalMs: number = SESSION_POLL_MS,
): SessionWatch => {
  let lived = false;
  const ask = async (): Promise<boolean> => {
    const lives = await sessionLives();
    if (lives || lived) wipe();
    lived = lives;
    return lives;
  };
  const timer = setInterval(() => {
    // a failed question is asked again at the next tick; the dispatcher's own question reaches its caller
    ask().catch(() => undefined);
  }, intervalMs);
  timer.unref();
  return {
    sessionLives: ask,
    stop: () => {
      clearInterval(timer);
    },
  };
};
