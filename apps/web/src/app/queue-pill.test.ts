import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { makeQueueScene } from '../testing/queue-scene.ts';
import { mountGallery, need, stubScrollArea } from './gallery-harness.ts';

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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});
/** The scene mounted on its open project, the pill drawn. */
async function open(scene = makeQueueScene()) {
  const one = await mountGallery(scene.queue.gallery.studio, `/p/${scene.project}`);
  mounted.push(one);
  await until(() => {
    expect(one.root.querySelector('[data-testid="queue-trigger"]')).not.toBeNull();
  });
  return { ...scene, ...one };
}

describe('the queue pill', () => {
  it('shares the status the memory pill reads again every 3 s on a desktop', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const scene = makeQueueScene();
    await open(scene);
    const first = scene.queue.calls.memoryStatus;

    await vi.advanceTimersByTimeAsync(3100);

    expect(scene.queue.calls.memoryStatus).toBeGreaterThan(first);
  });
});

describe('the queue pill on maintenance', () => {
  it('marks «Обслуговування» while the studio refuses agents, so the user cannot forget it is on', async () => {
    const scene = makeQueueScene();
    scene.queue.gallery.studio.status = {
      ...scene.queue.gallery.studio.status,
      maintenance: { message: 'Back at 18:00' },
    };
    const { root } = await open(scene);

    await until(() => {
      expect(need(root, '[data-testid="maintenance"]').getAttribute('aria-label')).toBe(
        w().web.widgets.cTopBar.queue.maintenance,
      );
    });
  });
});
