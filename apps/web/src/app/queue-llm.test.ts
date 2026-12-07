import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeLlmTask } from '../testing/fake-queue.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { click, mountGallery, need, stubScrollArea } from './gallery-harness.ts';
import { pressKey, triggerOf } from './queue-harness.ts';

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

async function openPopover(root: HTMLElement): Promise<void> {
  click(triggerOf(root));
  await until(() => {
    expect(document.activeElement?.hasAttribute('data-queue-row')).toBe(true);
  });
}

/** A scene with no frames: the lane holds only what the test puts in `llm`. */
function quietScene() {
  const scene = makeQueueScene();
  scene.queue.gallery.jobs = [];
  scene.queue.gallery.studio.status.queue = {
    paused: false,
    running: null,
    queued: 0,
    waitingGpu: 0,
    llm: [],
    loaded: [],
    warming: null,
    waitingModel: 0,
    spell: null,
    turns: [],
  };
  return scene;
}

describe('calls to the local LLM in the queue popover', () => {
  it('Del leaves a call that only cools down alone', async () => {
    const { root, queue } = await open(quietScene());
    queue.setQueue({ llm: [fakeLlmTask({ state: 'releasing' })] });
    await openPopover(root);

    pressKey('Delete');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(queue.calls.llmCancel).toEqual([]);
  });

  it('takes a waiting call off with its × through llm.cancel', async () => {
    const { root, queue } = await open();
    queue.setQueue({ llm: [fakeLlmTask({ id: 'llm_0000000007' })] });
    await openPopover(root);

    click(need(document.body, '[data-kind="llm"] .c-queue-row__cancel'));

    await until(() => {
      expect(queue.calls.llmCancel).toEqual(['llm_0000000007']);
    });
    expect(queue.calls.cancel).toEqual([]);
  });
});
