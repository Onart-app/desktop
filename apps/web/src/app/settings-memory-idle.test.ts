import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { useActStore } from '../shared/lib/index.ts';
import { MEMORY, memoryStudio } from '../testing/memory-settings-studio.ts';
import { until } from '../testing/until.ts';
import { useNetworkHarness } from './network-harness.ts';
import { find } from './settings-harness.ts';
import { idleSlider, openMemory, press } from './settings-memory-harness.ts';

useNetworkHarness();

const TO_RAM = 'memory-idle-to-ram';

/** A drag across stops: each key is one stop the slider crosses. */
const stepRight = async (testid: string, stops: number): Promise<void> => {
  for (let stop = 0; stop < stops; stop += 1) {
    press(idleSlider(testid), 'ArrowRight');
    await nextTick();
  }
};

describe('the idle sliders of «Локальний рушій»', () => {
  it('save a drag across several stops once, 300 ms after the last move, as one history row whose undo puts back the time before the drag', async () => {
    const memory = memoryStudio();
    await openMemory(memory.base);
    const acts = useActStore();
    const rowsBefore = acts.rows.length;
    vi.useFakeTimers();
    await stepRight(TO_RAM, 2);
    await vi.advanceTimersByTimeAsync(299);
    expect(memory.sets).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    await until(() => {
      expect(memory.sets).toHaveLength(1);
    });
    expect(memory.sets[0]).toEqual({ idleToRamMinutes: 30 });
    expect(acts.rows).toHaveLength(rowsBefore + 1);
    await acts.flipLatest('undo');
    expect(memory.base.settings.memory?.idleToRamMinutes).toBe(MEMORY.idleToRamMinutes);
    expect(memory.sets.at(-1)).toEqual({ idleToRamMinutes: 10 });
  });

  it('save nothing for a drag that comes back to the stored time', async () => {
    const memory = memoryStudio();
    await openMemory(memory.base);
    vi.useFakeTimers();
    await stepRight(TO_RAM, 1);
    press(idleSlider(TO_RAM), 'ArrowLeft');
    await nextTick();
    await vi.advanceTimersByTimeAsync(400);
    expect(memory.sets).toEqual([]);
  });

  it('save the last time when the section closes inside the 300 ms', async () => {
    const memory = memoryStudio();
    const mounted = await openMemory(memory.base);
    vi.useFakeTimers();
    await stepRight(TO_RAM, 1);
    expect(memory.sets).toEqual([]);
    // the section closes: another one takes its place
    await mounted.router.push('/settings/app');
    await until(() => {
      expect(find('[data-testid="settings-memory"]')).toBeNull();
    });
    expect(memory.sets).toEqual([{ idleToRamMinutes: 15 }]);
  });
});
