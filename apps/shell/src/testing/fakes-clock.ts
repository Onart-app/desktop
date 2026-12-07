/**
 * The fake clock of the shell's tests: time that only moves when a test says so. Only test files import this file.
 */
import type { ClockPort } from '../ports.ts';

/** A clock whose time only moves when a test says so; `sleep` moves it at once. */
export interface FakeClock extends ClockPort {
  /** Epoch milliseconds now. */
  time: number;
  /** Moves the clock forward and runs every repeating timer that falls due on the way, in order. */
  advance(ms: number): void;
}

/** A fresh {@link FakeClock} at an arbitrary epoch. */
export const fakeClock = (): FakeClock => {
  const timers = new Set<{ every: number; next: number; tick: () => void }>();
  const clock: FakeClock = {
    time: 1_000_000,
    now: () => clock.time,
    sleep: (ms) => {
      clock.advance(ms);
      return Promise.resolve();
    },
    every: (ms, tick) => {
      const timer = { every: ms, next: clock.time + ms, tick };
      timers.add(timer);
      return () => {
        timers.delete(timer);
      };
    },
    advance: (ms) => {
      const end = clock.time + ms;
      for (;;) {
        const due = [...timers].filter((timer) => timer.next <= end);
        const first = due.sort((a, b) => a.next - b.next)[0];
        if (first === undefined) break;
        clock.time = first.next;
        first.next += first.every;
        first.tick();
      }
      clock.time = end;
    },
  };
  return clock;
};
