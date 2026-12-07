import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need, stubScrollArea, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

// An edit adds versions to a card that already stands: the gallery shows a bigger number on its tile, so a toast counts them and
// «Показати» opens the newest one.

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

describe('the toast of new versions', () => {
  it('counts the versions an edit adds to a card and shows the newest one', async () => {
    const gallery = makeFakeGallery();
    const project = gallery.studio.projects[0]?.id ?? '';
    const base = fakeFrame({ projectId: project });
    gallery.frames = [base];
    const one = await mountGallery(gallery.studio, `/p/${project}`);
    mounted.push(one);
    await until(() => {
      expect(tilesOf(one.root)).toHaveLength(1);
    });

    gallery.create(fakeFrame({ projectId: project, cardId: base.id, parentId: base.id }));
    await until(() => {
      expect(toasts.map((toast) => toast.text)).toEqual([
        `1 ${w().web.shared.lib.plural.newVersion(1)}`,
      ]);
    });
    const newest = fakeFrame({ projectId: project, cardId: base.id, parentId: base.id });
    gallery.create(newest);
    await until(() => {
      expect(toasts.map((toast) => toast.text)).toEqual([
        `2 ${w().web.shared.lib.plural.newVersion(2)}`,
      ]);
    });

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(one.intents).toContainEqual({ kind: 'open', id: newest.id });
    });
  });
});
