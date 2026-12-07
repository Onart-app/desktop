import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref } from 'vue';

import { useDropHold } from './use-drop-hold.ts';

/** A hold over a list the test changes, whose answer the test gives. */
function setup() {
  const list = ref(0);
  const release = vi.fn();
  const hold = effectScope().run(() => useDropHold(list, release));
  if (hold === undefined) {
    throw new Error('no scope');
  }
  let give: (took: boolean) => void = () => undefined;
  const start = (): void => {
    hold.start(
      new Promise<boolean>((resolve) => {
        give = resolve;
      }),
    );
  };
  const answer = async (took: boolean, wait = 0): Promise<void> => {
    give(took);
    await vi.advanceTimersByTimeAsync(wait);
  };
  return { list, release, hold, start, answer };
}

describe('useDropHold', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ends when the list changes after the answer, at once on a refusal, and by itself when the list never changes', async () => {
    const changes = setup();
    changes.start();
    await changes.answer(true);
    expect(changes.release).not.toHaveBeenCalled();
    changes.list.value = 1;
    await nextTick();
    expect(changes.release).toHaveBeenCalledTimes(1);

    const refused = setup();
    refused.start();
    await refused.answer(false);
    expect(refused.release).toHaveBeenCalledTimes(1);

    const still = setup();
    still.start();
    await still.answer(true, 5000);
    expect(still.release).toHaveBeenCalledTimes(1);
  });

  it('ends at the answer when the list changed before it (the event can beat the answer)', async () => {
    const one = setup();
    one.start();
    one.list.value = 1;
    await nextTick();
    expect(one.release).not.toHaveBeenCalled();
    await one.answer(true);
    expect(one.release).toHaveBeenCalledTimes(1);
  });

  it('never releases what came next: an answer after `cancel` is nobody’s', async () => {
    const one = setup();
    one.start();
    one.hold.cancel();
    await one.answer(true, 5000);
    expect(one.release).not.toHaveBeenCalled();
  });
});
