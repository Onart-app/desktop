/**
 * The real {@link ClockPort}: `Date` and Node timers, no Electron. An instance's attach wait
 * and idle quit read time through the port so tests can move it; `main.ts` hands the shell this one.
 */
import type { ClockPort } from './ports.ts';

/** Wall-clock time and timers; a repeating timer never keeps the process alive. */
export const systemClock: ClockPort = {
  now: () => Date.now(),
  sleep: (ms) =>
    new Promise((resolve) => {
      setTimeout(resolve, ms);
    }),
  every: (ms, tick) => {
    const timer = setInterval(tick, ms);
    timer.unref();
    return () => {
      clearInterval(timer);
    };
  },
};
