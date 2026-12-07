import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need, stubScrollArea, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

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

/** A project whose folder is gone, opened with two frames. */
async function lostProject(lost: boolean) {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  if (lost) {
    gallery.studio.lostFolders.add(project);
  }
  gallery.frames = [fakeFrame({ projectId: project }), fakeFrame({ projectId: project })];
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(2);
  });
  return one;
}

describe('a project whose folder is gone', () => {
  it('wears an icon in the head that opens the way to change the folder', async () => {
    const { root } = await lostProject(true);

    await until(() => {
      expect(root.querySelector('[data-testid="gallery-lost"]')).not.toBeNull();
    });
    click(need(root, '[data-testid="gallery-lost"]'));

    await until(() => {
      expect(document.body.textContent).toContain(
        w().web.widgets.cProjectsPanel.relocate.title('Sandbox'),
      );
    });
  });
});
