import { PROGRESS_GAP_MS } from '@onart/core';
import { systemClock } from '@onart/infra';

/**
 * The status of one long act, held and told: `settle` takes the new status and passes it to `tell` (the event on the stream); a step of the work
 * (`step`) is told at most once per `PROGRESS_GAP_MS`, every other change at once. `current` answers the status as it stands.
 */
export function statusHolder<S>(initial: S, tell: (status: S) => void) {
  let status = initial;
  let published = 0;
  return {
    current: (): S => status,
    settle: (next: S, step = false): void => {
      status = next;
      const now = systemClock.now().getTime();
      if (!step || now - published >= PROGRESS_GAP_MS) {
        published = now;
        tell(next);
      }
    },
  };
}
