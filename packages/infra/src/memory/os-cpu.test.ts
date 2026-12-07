import { describe, expect, it } from 'vitest';

import { makeOsCpuProbe } from './os-cpu.ts';

const cpu = (busy: number, idle: number) => ({ user: busy, nice: 0, sys: 0, irq: 0, idle });

/** A probe over hand-moved counters and a hand-moved clock. */
const world = (start: ReturnType<typeof cpu>[]) => {
  const state = { times: start, at: 0 };
  const probe = makeOsCpuProbe({ times: () => state.times, now: () => state.at });
  return { state, probe };
};

describe('makeOsCpuProbe', () => {
  it('reads the busy share of all CPUs between two reads, in whole percent', () => {
    const { state, probe } = world([cpu(0, 0), cpu(0, 0)]);
    state.times = [cpu(30, 70), cpu(10, 90)];
    state.at = 3000;
    expect(probe.read()).toBe(20);
    state.times = [cpu(30 + 100, 70), cpu(10 + 100, 90)];
    state.at = 6000;
    expect(probe.read()).toBe(100);
  });

  it('answers the last figure to a read less than a second after it', () => {
    const { state, probe } = world([cpu(0, 0)]);
    state.times = [cpu(50, 50)];
    state.at = 3000;
    expect(probe.read()).toBe(50);
    state.times = [cpu(50, 150)];
    state.at = 3200;
    expect(probe.read()).toBe(50);
  });

  it('gives no reading when no time passed in the counters or there are no CPUs', () => {
    const still = world([cpu(5, 5)]);
    still.state.at = 3000;
    expect(still.probe.read()).toBeNull();
    const none = world([]);
    none.state.at = 3000;
    expect(none.probe.read()).toBeNull();
  });
});
