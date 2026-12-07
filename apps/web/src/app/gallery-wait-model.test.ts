import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeJob, makeFakeGallery } from '../testing/fake-gallery.ts';
import { fakeMemory, fakeMemoryPart, STUB_PART } from '../testing/fake-memory.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need } from './gallery-harness.ts';
import { stubScrollArea } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

// A frame that waits for a model that is not on its way into memory offers the way out on its own tile.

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
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('the tile of a frame that waits for its model', () => {
  it('offers «Потрібне в памʼять», which loads the parts the waiting frames need', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    gallery.frames = [];
    gallery.jobs = [fakeJob({ projectId: project, state: 'waiting_model' })];
    const part = fakeMemoryPart({
      key: STUB_PART,
      role: 'diffusion',
      name: 'Stub',
      neededBy: 1,
    });
    gallery.studio.client.memory.status = () => Promise.resolve(fakeMemory({ parts: [part] }));
    const load = vi.fn(() => Promise.resolve({ results: [] }));
    Object.assign(gallery.studio.client.memory, { load });
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(one.root.querySelector('[data-testid="work-load-needed"]')).not.toBeNull();
    });

    click(need(one.root, '[data-testid="work-load-needed"]'));

    await until(() => {
      expect(load).toHaveBeenCalledTimes(1);
    });
  });
});
