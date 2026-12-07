import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

import { STAND_GRACE_MS } from './bar-dot.ts';
import { useSettledDot } from './use-bar-dot.ts';

import type { BarDot } from './bar-dot.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** The dot a scope draws from a source the test moves. */
function settled(start: BarDot) {
  const source = ref<BarDot>(start);
  const scope = effectScope();
  const dot = scope.run(() => useSettledDot(source));
  if (dot === undefined) {
    throw new Error('the scope did not run');
  }
  return { source, dot, scope };
}

describe('the dot a bar icon draws', () => {
  it('shows every state at once but the blink', async () => {
    const { source, dot } = settled(null);
    source.value = 'moving';
    await nextTick();
    expect(dot.value).toBe('moving');
    source.value = 'finished';
    await nextTick();
    expect(dot.value).toBe('finished');
  });

  it('blinks only once work has stood for the grace, and not for a job that just started', async () => {
    const { source, dot } = settled(null);
    source.value = 'standing';
    await nextTick();
    vi.advanceTimersByTime(STAND_GRACE_MS - 1);
    expect(dot.value).toBeNull();
    // the lane took the job in time: it never blinked
    source.value = 'moving';
    await nextTick();
    vi.advanceTimersByTime(STAND_GRACE_MS);
    expect(dot.value).toBe('moving');
  });

  it('keeps the lit dot through the grace, then blinks, and a lit job ends the blink at once', async () => {
    const { source, dot } = settled('moving');
    source.value = 'standing';
    await nextTick();
    expect(dot.value).toBe('moving');
    vi.advanceTimersByTime(STAND_GRACE_MS);
    expect(dot.value).toBe('standing');
    source.value = 'moving';
    await nextTick();
    expect(dot.value).toBe('moving');
  });

  it('blinks after the grace when the page opens on standing work', () => {
    const { dot } = settled('standing');
    expect(dot.value).toBeNull();
    vi.advanceTimersByTime(STAND_GRACE_MS);
    expect(dot.value).toBe('standing');
  });
});
