import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { click, mountGallery, need, stubScrollArea } from './gallery-harness.ts';
import { pressKey, rowsOf, triggerOf } from './queue-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';
import { until } from '../testing/until.ts';

const mounted: MountedGallery[] = [];
beforeEach(() => {
  stubScrollArea();
});
afterEach(() => {
  for (const one of mounted.splice(0).reverse()) {
    one.cleanup();
  }
  clearToasts();
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** The scene mounted on its open project, with the status line drawn. */
async function open(scene = makeQueueScene()) {
  const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelector('[data-testid="queue-trigger"]')).not.toBeNull();
  });
  return { ...scene, ...one };
}

/** Opens the popover by a click on the status line and waits until its first row has focus. */
async function openPopover(root: HTMLElement): Promise<void> {
  click(triggerOf(root));
  await until(() => {
    expect(document.activeElement?.hasAttribute('data-queue-row')).toBe(true);
  });
}

describe('the queue popover', () => {
  it('takes off the focused row with Del: the request in «Зараз», then a waiting request in «Далі»', async () => {
    const { root, queue, fox, bird } = await open();
    await openPopover(root);

    pressKey('Delete');
    expect(queue.calls.cancel).toEqual([{ turnId: fox.turn.id }]);

    // the request leaves «Зараз» once the studio says so; focus stays on a row meanwhile
    await until(() => {
      expect(rowsOf()[0]?.[0]).toBe('next');
    });
    pressKey('Home');
    pressKey('Delete');
    expect(queue.calls.cancel.at(-1)).toEqual({ turnId: bird.turn.id });
    // focus stays inside, on the neighbour of the row that goes
    expect(document.activeElement?.hasAttribute('data-queue-row')).toBe(true);
  });
});

describe('the status line', () => {
  it('a frozen list (the event stream lost) sends no cancel on Del', async () => {
    const { root, queue } = await open();
    await openPopover(root);

    queue.gallery.studio.refuseEvents(true);
    queue.gallery.studio.drop();

    await until(() => {
      expect(document.body.querySelector('.c-queue-row_frozen')).not.toBeNull();
    });
    pressKey('Delete');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(queue.calls.cancel).toEqual([]);
  });
});

describe('pause and resume', () => {
  it('the popover’s pause button sends queue.pause, then queue.resume (the pill has none)', async () => {
    const { root, queue } = await open();
    expect(root.querySelector('[data-testid="status"] button[aria-pressed]')).toBeNull();
    await openPopover(root);
    const pauseButton = (): HTMLElement => need(document.body, '[data-testid=queue-pause]');

    click(pauseButton());
    await until(() => {
      expect(queue.calls.pause).toBe(1);
    });

    click(pauseButton());
    await until(() => {
      expect(queue.calls.resume).toBe(1);
    });
  });
});
