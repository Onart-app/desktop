import { MINUTE_MS } from './table-types.ts';

import type { PartTable } from './part-table.ts';
import type { Clock, MemoryConfig } from './ports.ts';

/** What a bare engine's idle-out reads: the clock, the settings and the table. */
export interface BareEngineDeps {
  readonly clock: Clock;
  readonly config: MemoryConfig;
  readonly table: PartTable;
}

/**
 * The idle-out of a bare engine: an engine process that is up and holds no part (after «Вивантажити все») stops once it
 * has held nothing for the idle-out time, as it does with its last part going idle, so a long-idle CUDA context does not fail
 * the next frame. «Ніколи» keeps it. The clock starts when the timer first sees the engine bare.
 */
export interface BareEngineClock {
  /** The instant the bare engine's stop falls due, or `undefined` when the engine is not bare or the idle-out is «Ніколи». */
  dueAt(): number | undefined;
  /** The stop was asked: the clock starts over, so a stop that is slow or fails is asked again after a whole idle-out. */
  restart(): void;
}

/** The clock of a bare engine's idle-out. */
export const makeBareEngineClock = (deps: BareEngineDeps): BareEngineClock => {
  let since: number | undefined;
  return {
    dueAt: () => {
      if (!deps.table.engineReady() || deps.table.engineHolds()) {
        since = undefined;
        return undefined;
      }
      since ??= deps.clock.now().getTime();
      const out = deps.config.idleMinutes().out;
      return out === null ? undefined : since + out * MINUTE_MS;
    },
    restart: () => {
      since = undefined;
    },
  };
};
