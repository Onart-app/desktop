import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeMemoryPart } from '../testing/fake-memory.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { until } from '../testing/until.ts';
import { toasts } from './environment-harness.ts';
import { click, need } from './gallery-harness.ts';
import { installMemoryHooks, openScene, openWindow } from './memory-harness.ts';

installMemoryHooks();

const HELPER = 'llm';

/** The window open on a helper whose start is running; `cancelled` is what `memory.cancel` answers. */
async function openWithStartingHelper(cancelled: boolean) {
  const scene = makeQueueScene();
  const { queue } = scene;
  queue.setMemory({
    parts: [
      fakeMemoryPart({ key: HELPER, role: 'llm', name: 'Qwen', models: [], state: 'loading' }),
    ],
  });
  const memory = queue.client.memory as unknown as {
    cancel: (input: { key: string }) => Promise<{ cancelled: boolean }>;
  };
  memory.cancel = (input) => {
    queue.calls.memoryCancel.push(input.key);
    return Promise.resolve({ cancelled });
  };
  const one = await openScene(scene);
  await openWindow(one.root);
  return { queue };
}

describe('the memory window: «Зупинити» on a starting row', () => {
  it('says there is nothing to stop when the studio had no start of that part to stop', async () => {
    const { queue } = await openWithStartingHelper(false);
    click(need(document.body, `[data-testid="part-${HELPER}"] [data-memory-action]`));
    await until(() => {
      expect(toasts()).toContain(w().web.entities.memory.acts.nothingToCancel);
    });
    expect(queue.calls.memoryCancel).toEqual([HELPER]);
  });

  it('says nothing when the start was cancelled', async () => {
    const { queue } = await openWithStartingHelper(true);
    click(need(document.body, `[data-testid="part-${HELPER}"] [data-memory-action]`));
    await until(() => {
      expect(queue.calls.memoryCancel).toEqual([HELPER]);
    });
    expect(toasts()).toEqual([]);
  });
});
