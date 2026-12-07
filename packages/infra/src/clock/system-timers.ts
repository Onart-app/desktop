import type { Timers } from '@onart/core';

/**
 * The real `Timers`: `setTimeout` that never keeps the process alive, so an armed idle
 * deadline cannot hold up a shutdown.
 */
export const systemTimers: Timers = {
  after: (ms, run) => {
    const handle = setTimeout(run, ms);
    handle.unref();
    return () => {
      clearTimeout(handle);
    };
  },
};
