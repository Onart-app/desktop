import { afterEach, describe, expect, it, vi } from 'vitest';

import { ANTS_BUDGET_MS, ANTS_IDLE_MS, useAnts } from './use-ants.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('useAnts', () => {
  it('hides from a stroke’s press until the trace after it lands, and shows again where the stroke was called off', async () => {
    vi.useFakeTimers();
    let drawing = true;
    const ants = useAnts({ trace: () => () => 'M0 0Z', drawing: () => drawing });
    ants.hold();
    expect(ants.hidden.value).toBe(true);
    drawing = false;
    ants.soon();
    ants.release();
    expect(ants.hidden.value).toBe(true);
    await vi.advanceTimersByTimeAsync(ANTS_IDLE_MS * 2);
    expect(ants.hidden.value).toBe(false);
    expect(ants.path.value).toBe('M0 0Z');
    ants.hold();
    ants.release();
    expect(ants.hidden.value).toBe(false);
  });

  it('samples every second pixel after a trace that overran its budget', async () => {
    vi.useFakeTimers();
    const steps: number[] = [];
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const ants = useAnts({
      trace: () => (step) => {
        steps.push(step);
        clock += ANTS_BUDGET_MS + 1;
        return 'M0 0Z';
      },
      drawing: () => false,
    });
    ants.soon();
    await vi.advanceTimersByTimeAsync(ANTS_IDLE_MS * 2);
    ants.soon();
    await vi.advanceTimersByTimeAsync(ANTS_IDLE_MS * 2);
    expect(steps).toEqual([1, 2]);
  });
});
