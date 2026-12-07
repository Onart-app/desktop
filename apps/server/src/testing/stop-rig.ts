import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { makeSqliteEventBus, openStudioDatabase, systemClock } from '@onart/infra';

import type { EventBus } from '@onart/core';

/** A studio's database and bus on a temp folder, with its stop in the studio's order: first the signal, then the database. */
export interface StopRig {
  /** The studio's persisted bus: a publish after the database closed throws. */
  readonly bus: EventBus;
  /** What the studio's stop aborts before the database closes. */
  readonly stopping: AbortSignal;
  /** The events published after {@link stop} was called. */
  readonly publishedAfterStop: () => number;
  /** The studio's stop: aborts the signal, then closes the database. */
  readonly stop: () => void;
  /** Resolves after the turns a late answer settles in, with the rejections nobody handled until then. */
  readonly settled: () => Promise<readonly unknown[]>;
  /** Closes the database if the test did not and removes the folder. */
  readonly dispose: () => Promise<void>;
}

/** Opens a {@link StopRig}; its `dispose` ends what it opened. */
export const openStopRig = async (): Promise<StopRig> => {
  const dir = await mkdtemp(join(tmpdir(), 'stop-rig-'));
  const database = openStudioDatabase({ file: join(dir, 'studio.db'), clock: systemClock });
  const real = makeSqliteEventBus({ db: database.db, clock: systemClock });
  const controller = new AbortController();
  const lost: unknown[] = [];
  const lose = (reason: unknown): void => {
    lost.push(reason);
  };
  process.on('unhandledRejection', lose);
  let stopped = false;
  let after = 0;
  let closed = false;
  const close = (): void => {
    if (!closed) {
      closed = true;
      database.close();
    }
  };
  const bus: EventBus = {
    ...real,
    publish: (event) => {
      if (stopped) {
        after += 1;
      }
      return real.publish(event);
    },
  };
  return {
    bus,
    stopping: controller.signal,
    publishedAfterStop: () => after,
    stop: () => {
      stopped = true;
      controller.abort();
      close();
    },
    settled: async () => {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
      return lost;
    },
    dispose: async () => {
      process.off('unhandledRejection', lose);
      close();
      await rm(dir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
};
