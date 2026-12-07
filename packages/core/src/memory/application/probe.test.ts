import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeFakeGpu,
  makeFakeMemory,
  makeManualTimers,
} from '../../system/testing/index.ts';
import {
  makeFakeLlm,
  makeFakeMemoryEngine,
  makeFakeProcessMemory,
  QWEN_IDLE_GPU,
  ROOMY_RAM,
  settle,
} from '../testing/index.ts';

import { makeProbe } from './probe.ts';

const BASE = Date.parse('2026-10-24T10:00:00.000Z');

describe('probe', () => {
  it('coalesces concurrent reads, caches a reading for 1 s, and runs its timer only while a transition is open', async () => {
    const clock = makeFixedClock(new Date(BASE).toISOString());
    const timers = makeManualTimers();
    const gpu = makeFakeGpu(QWEN_IDLE_GPU);
    const probe = makeProbe({
      clock,
      timers,
      gpu,
      ram: makeFakeMemory(ROOMY_RAM),
      processes: makeFakeProcessMemory(),
      engine: makeFakeMemoryEngine(),
      llm: makeFakeLlm(),
      onReading: () => undefined,
    });

    const [first, second] = await Promise.all([probe.read(), probe.read()]);
    expect(gpu.reads).toBe(1);
    expect(second).toBe(first);
    await probe.read();
    expect(gpu.reads).toBe(1);

    // One second later, a new read; then a transition opens and the timer reads each second.
    let elapsed = 0;
    const moveSeconds = async (seconds: number): Promise<void> => {
      for (let step = 0; step < seconds; step += 1) {
        elapsed += 1000;
        clock.set(new Date(BASE + elapsed).toISOString());
        timers.advance(1000);
        await settle();
      }
    };
    await moveSeconds(1);
    await probe.read();
    expect(gpu.reads).toBe(2);

    let confirmed = false;
    let timedOut = false;
    probe.follow(
      () => !confirmed,
      () => {
        timedOut = true;
      },
    );
    expect(timers.pending()).toBe(1);
    await moveSeconds(1);
    expect(gpu.reads).toBe(3);
    confirmed = true;
    await moveSeconds(1);
    expect(timers.pending()).toBe(0);
    const readsAfterConfirm = gpu.reads;
    await moveSeconds(5);
    expect(gpu.reads).toBe(readsAfterConfirm);

    // A transition nobody confirms is given up after 120 s, and the timer stops.
    probe.follow(
      () => true,
      () => {
        timedOut = true;
      },
    );
    await moveSeconds(120);
    expect(timedOut).toBe(true);
    expect(timers.pending()).toBe(0);
  });
});
