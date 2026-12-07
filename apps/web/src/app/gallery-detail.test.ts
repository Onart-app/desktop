import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { mountGallery, press, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

import type { FakeGallery } from '../testing/fake-gallery.ts';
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
  vi.restoreAllMocks();
  localStorage.clear();
});

/** A gallery of `count` frames, opened on its project; `prepare` shapes the fake studio before the page mounts. */
const setup = async (count: number, prepare: (gallery: FakeGallery) => void = () => undefined) => {
  const gallery = makeFakeGallery();
  prepare(gallery);
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, () => fakeFrame({ projectId: project }));
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(count);
  });
  return { gallery, project, ...one };
};

const hover = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('mouseenter'));
};

const toastText = (): string => document.querySelector('.c-toast-host')?.textContent ?? '';

describe('«Деталізувати» in the gallery', () => {
  const withoutDetail = (made: FakeGallery): void => {
    made.models = made.models.map((model) => ({
      ...model,
      profiles: model.profiles.filter((profile) => profile.name !== 'detail'),
    }));
  };

  it('says so when D is pressed on a frame whose model cannot', async () => {
    const { gallery, root } = await setup(2, withoutDetail);
    hover(tileOf(root, gallery.at(0)));
    press('KeyD');

    await until(() => {
      expect(toastText()).toContain(w().web.features.frameActions.cannotRefine);
    });
    expect(gallery.calls.submit).toEqual([]);
  });

  it('says the model is gone when D is pressed on a frame whose model is no longer listed', async () => {
    const { gallery, root } = await setup(2, (made) => {
      made.models = [];
    });
    hover(tileOf(root, gallery.at(0)));
    press('KeyD');

    await until(() => {
      expect(toastText()).toContain(w().web.features.frameActions.modelGone);
    });
    expect(gallery.calls.submit).toEqual([]);
  });

  it('queues one job when D is pressed twice, and says the second is pending', async () => {
    const { gallery, root } = await setup(2);
    hover(tileOf(root, gallery.at(0)));
    press('KeyD');
    press('KeyD');

    await until(() => {
      expect(toastText()).toContain(w().web.features.frameActions.detailPending);
    });
    expect(gallery.calls.submit).toHaveLength(1);
  });

  it('opens the frame when «Деталізувати» is answered from the cache', async () => {
    const { gallery, root, intents } = await setup(2);
    gallery.cachedFrame = gallery.at(1).id;
    hover(tileOf(root, gallery.at(0)));
    press('KeyD');

    await until(() => {
      expect(intents).toEqual([{ kind: 'open', id: gallery.at(1).id }]);
    });
  });
});
