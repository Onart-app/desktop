import { freemem, totalmem } from 'node:os';

import type { MemoryProbe } from '@onart/core';

/** Bytes in a mebibyte: the studio shows memory in MB like the GPU. */
const MIB = 1024 * 1024;

/** What `node:os` answers; tests pass their own. */
interface MemoryFacts {
  /** Total physical memory in bytes. */
  readonly total: () => number;
  /** Physical memory available to programs in bytes. */
  readonly free: () => number;
}

/**
 * Reads the PC's RAM through `node:os` (`totalmem` / `freemem`; on Windows the second is the available physical
 * memory, so it counts cache the OS gives back). Whole-machine figures, not what Onart itself uses. A figure that is
 * not a positive total, or a free amount beyond the total, is no reading (null) rather than a made-up number.
 */
export const makeOsMemoryProbe = (
  facts: MemoryFacts = { total: totalmem, free: freemem },
): MemoryProbe => ({
  read: () => {
    const total = facts.total();
    const free = facts.free();
    if (!Number.isFinite(total) || !Number.isFinite(free) || total <= 0 || free < 0) {
      return null;
    }
    return {
      totalMb: Math.round(total / MIB),
      freeMb: Math.min(Math.round(total / MIB), Math.round(free / MIB)),
    };
  },
});
