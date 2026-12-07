import type { Clock } from '../../system/index.ts';

/** A clock that moves only when `sleep` is asked to wait: a start that never answers reaches its deadline at once. */
export const makeSteppedTime = (
  startMs = Date.parse('2026-10-19T10:00:00.000Z'),
): { readonly clock: Clock; readonly sleep: (ms: number) => Promise<void> } => {
  let now = startMs;
  return {
    clock: { now: () => new Date(now) },
    sleep: (ms) => {
      now += ms;
      return Promise.resolve();
    },
  };
};
