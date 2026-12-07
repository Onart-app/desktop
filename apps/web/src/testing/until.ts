import { vi } from 'vitest';

/**
 * How many turns `until` tries a check before it gives up and throws the check's last error. A turn is one event-loop turn
 * (or, under fake timers, one step of the fake clock), so the budget is counted in turns, never in milliseconds: the app
 * reaches a state in a fixed number of turns whatever the machine's load, while a budget in milliseconds is spent by a
 * loaded machine before the app is done.
 */
const TURNS = 2000;

/**
 * How far one turn moves a fake clock. A fake clock never fires a timer by itself, so each turn advances it by this step:
 * an app timer (a retry, a debounce, a toast's lifetime) fires within the turn budget without any wall-clock wait. Small
 * enough that a timer is not overshot by much, and counted in turns like everything else in `until`.
 */
const FAKE_TURN_MS = 10;

/**
 * Lets the app run one turn: under fake timers the fake clock advances by `FAKE_TURN_MS` (which also flushes promise chains
 * and timers that fall due); otherwise one `setTimeout(0)` lets the event loop run (a timer's wake-up, so promise chains,
 * Vue's flush and the query cache's notifications advance).
 */
const turn = async (): Promise<void> => {
  if (vi.isFakeTimers()) {
    await vi.advanceTimersByTimeAsync(FAKE_TURN_MS);
    return;
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
};

/**
 * Runs `check` until it stops throwing (or rejecting) and answers what it returned, one turn apart. The one wait a test of
 * the SPA uses: `vi.waitFor` is banned in `apps/web/src` (eslint), because it spends 1000 ms of wall clock, which a machine
 * under load (a full test run of another worktree beside this one) takes for one render, and fails a test that only needed
 * more turns. A test whose path crosses a real app timer switches to fake timers first (`vi.useFakeTimers`), so each turn
 * advances that timer; it never waits for it in milliseconds.
 */
export async function until<T>(check: () => T | Promise<T>): Promise<T> {
  let failure: unknown;
  for (let attempt = 0; attempt < TURNS; attempt += 1) {
    try {
      return await check();
    } catch (error) {
      failure = error;
    }
    await turn();
  }
  throw failure;
}
