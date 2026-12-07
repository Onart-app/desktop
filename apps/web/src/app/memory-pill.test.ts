import { describe, expect, it, vi } from 'vitest';

import { useDraftStore } from '../features/compose/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { installMemoryHooks, openScene, trigger } from './memory-harness.ts';
import { setWidth } from './settings-harness.ts';
import { until } from '../testing/until.ts';

installMemoryHooks();

describe('the memory pill', () => {
  it('reads the status again every 3 s on a desktop, and not at all on the phone while the sheet is closed', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const desktop = makeQueueScene();
    await openScene(desktop);
    const first = desktop.queue.calls.memoryStatus;
    await vi.advanceTimersByTimeAsync(3100);
    expect(desktop.queue.calls.memoryStatus).toBeGreaterThan(first);

    setWidth(390);
    const phone = makeQueueScene();
    await openScene(phone);
    // the first readings (the pill, the panel's button, ✦) land; then the count must stand still
    await until(() => {
      expect(phone.queue.calls.memoryStatus).toBeGreaterThan(0);
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const once = phone.queue.calls.memoryStatus;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(phone.queue.calls.memoryStatus).toBe(once);
    expect(trigger(document.body)).not.toBeNull();
  });

  it('is drawn before the first reading and waits (no window on a click), then opens once the reading is in', async () => {
    const scene = makeQueueScene();
    const memory = scene.queue.client.memory as unknown as {
      status: (input?: unknown) => Promise<unknown>;
    };
    const answer = memory.status.bind(memory);
    let reading!: () => void;
    const held = new Promise<void>((resolve) => {
      reading = resolve;
    });
    memory.status = (input) => held.then(() => answer(input));
    await openScene(scene);

    expect(trigger(document.body).getAttribute('aria-disabled')).toBe('true');
    trigger(document.body).click();
    expect(document.body.querySelector('[data-testid="memory-popover"]')).toBeNull();

    reading();
    await until(() => {
      expect(trigger(document.body).getAttribute('aria-disabled')).toBeNull();
    });
    trigger(document.body).click();
    await until(() => {
      expect(document.body.querySelector('[data-testid="memory-popover"]')).not.toBeNull();
    });
  });
});

describe('the memory pill across a model change', () => {
  it('keeps its reading while the reading of the new model loads, so a press opens the window', async () => {
    const scene = makeQueueScene();
    const memory = scene.queue.client.memory as unknown as {
      status: (input?: unknown) => Promise<unknown>;
    };
    const answer = memory.status.bind(memory);
    const stub = scene.queue.gallery.models[0];
    if (stub !== undefined) scene.queue.gallery.models.push({ ...stub, id: 'second' });
    const held: { release: (() => void) | null; on: boolean } = { release: null, on: false };
    memory.status = (input) => {
      if (!held.on) return answer(input);
      return new Promise((resolve) => {
        held.release = () => {
          resolve(answer(input));
        };
      });
    };
    await openScene(scene);
    await until(() => {
      expect(trigger(document.body).getAttribute('aria-disabled')).toBeNull();
    });
    await until(() => {
      expect(useDraftStore().modelId).not.toBeNull();
    });

    held.on = true;
    useDraftStore().modelId = 'second';
    await until(() => {
      expect(held.release).not.toBeNull();
    });
    expect(trigger(document.body).getAttribute('aria-disabled')).toBeNull();
    trigger(document.body).click();
    await until(() => {
      expect(document.body.querySelector('[data-testid="memory-popover"]')).not.toBeNull();
    });
    held.release?.();
  });
});
