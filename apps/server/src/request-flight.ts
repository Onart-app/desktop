import { AsyncLocalStorage } from 'node:async_hooks';

import type { Timers } from '@onart/core';
import type { Handler } from './folder-unit.ts';

/** The requests a data folder's handler has taken in and not yet answered, and how a switch of the folder waits for them. */
export interface RequestFlight {
  /** The handler with every request counted from its entry to its answer. */
  readonly handler: Handler;
  /**
   * Resolves `true` once every request but the caller's own has been answered, `false` when `ms` pass first. The caller's own
   * request is the one this call runs inside (the switch call itself), which would otherwise wait for its own end.
   */
  readonly drained: (timers: Timers, ms: number) => Promise<boolean>;
}

/** Counts the requests `inner` answers: the one place every request of a folder's unit passes. */
export const keepFlight = (inner: Handler): RequestFlight => {
  const caller = new AsyncLocalStorage<symbol>();
  const running = new Set<symbol>();
  const watchers = new Set<() => void>();

  const handler: Handler = async (request, env) => {
    const id = Symbol('request');
    running.add(id);
    try {
      return await caller.run(id, () => inner(request, env));
    } finally {
      running.delete(id);
      for (const watcher of [...watchers]) {
        watcher();
      }
    }
  };

  const drained = (timers: Timers, ms: number): Promise<boolean> =>
    new Promise((resolve) => {
      const own = caller.getStore();
      const others = (): boolean => [...running].some((id) => id !== own);
      if (!others()) {
        resolve(true);
        return;
      }
      const watcher = (): void => {
        if (!others()) {
          watchers.delete(watcher);
          cancel();
          resolve(true);
        }
      };
      const cancel = timers.after(ms, () => {
        watchers.delete(watcher);
        resolve(false);
      });
      watchers.add(watcher);
    });

  return { handler, drained };
};
