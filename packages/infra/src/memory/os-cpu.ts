import { cpus } from 'node:os';

import type { CpuProbe } from '@onart/core';

/** One logical CPU's times in ms, as `os.cpus()[i].times` reports them (the fields the load needs). */
interface CpuTimes {
  readonly user: number;
  readonly nice: number;
  readonly sys: number;
  readonly irq: number;
  readonly idle: number;
}

/** What `node:os` answers; tests pass their own. */
interface CpuFacts {
  /** The cumulative times of every logical CPU. */
  readonly times: () => readonly CpuTimes[];
  /** The clock in ms. */
  readonly now: () => number;
}

/** Two reads closer than this answer the previous figure: a second client polling at once must not read a sliver of time. */
const MIN_SAMPLE_MS = 1000;

const sum = (all: readonly CpuTimes[]): { busy: number; total: number } => {
  let busy = 0;
  let total = 0;
  for (const t of all) {
    const work = t.user + t.nice + t.sys + t.irq;
    busy += work;
    total += work + t.idle;
  }
  return { busy, total };
};

/**
 * Reads the PC's CPU load through `node:os` `cpus()` times: the share of non-idle time between two reads,
 * as a whole percent over all logical CPUs. The baseline is taken when the probe is made, so the first read already
 * covers the time since then; a read less than a second after the last answers the last figure. Null when there are no
 * CPUs, no time has passed in the counters, or the figures are not numbers.
 */
export const makeOsCpuProbe = (
  facts: CpuFacts = { times: () => cpus().map((cpu) => cpu.times), now: Date.now },
): CpuProbe => {
  let last = sum(facts.times());
  let lastAt = facts.now();
  let figure: number | null = null;
  return {
    read: () => {
      const at = facts.now();
      if (at - lastAt < MIN_SAMPLE_MS && figure !== null) {
        return figure;
      }
      const now = sum(facts.times());
      const total = now.total - last.total;
      const busy = now.busy - last.busy;
      last = now;
      lastAt = at;
      if (!Number.isFinite(total) || !Number.isFinite(busy) || total <= 0 || busy < 0) {
        figure = null;
        return null;
      }
      figure = Math.min(100, Math.round((busy / total) * 100));
      return figure;
    },
  };
};
