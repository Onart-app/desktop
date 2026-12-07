import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, press, stubScrollArea, tileOf, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

/**
 * Where the gallery's cursor stands after the studio moves it: a frame deleted, the viewer closed on another frame, a key from a
 * control outside the gallery, and the session that ignores the author filter.
 */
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
  setPage();
});

/** A gallery of `count` frames of the first project, newest first, mounted and drawn. */
async function setup(count = 8) {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = Array.from({ length: count }, () => fakeFrame({ projectId: project }));
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(count);
  });
  return { gallery, ...one };
}

describe('Home and End in the gallery', () => {
  it('select the last and the first frame, wherever the cursor stood', async () => {
    const { gallery, root, frames } = await setup(5);
    click(tileOf(root, gallery.at(2)));

    press('End');
    await until(() => {
      expect(frames.selected).toEqual([gallery.at(4).id]);
    });

    // the tile End led to has the focus, and the next key goes from it
    press('Home', {}, document.activeElement ?? window);
    await until(() => {
      expect(frames.selected).toEqual([gallery.at(0).id]);
    });
  });
});

describe('Del in the gallery', () => {
  it('selects the frame that took the deleted one’s place, and the next arrow goes on from it', async () => {
    const { gallery, root, frames } = await setup();
    click(tileOf(root, gallery.at(1)));
    press('Delete');
    await until(() => {
      expect(tilesOf(root)).toHaveLength(7);
    });
    expect(frames.selected).toEqual([gallery.at(2).id]);

    press('ArrowRight');
    await until(() => {
      expect(frames.selected).toEqual([gallery.at(3).id]);
    });
  });
});

describe('closing the viewer', () => {
  it('leaves the gallery on the frame the viewer ended on, selected and in focus', async () => {
    const { gallery, root, frames, router } = await setup();
    frames.emit({ kind: 'open', id: gallery.at(0).id });
    await until(() => {
      expect(router.currentRoute.value.query.frame).toBe(gallery.at(0).id);
    });
    for (const stepped of [gallery.at(1), gallery.at(2)]) {
      press('ArrowRight');
      await until(() => {
        expect(router.currentRoute.value.query.frame).toBe(stepped.id);
      });
    }

    press('Escape');
    await until(() => {
      expect(router.currentRoute.value.query.frame).toBeUndefined();
    });
    await until(() => {
      expect(frames.selected).toEqual([gallery.at(2).id]);
    });
    await until(() => {
      expect(document.activeElement).toBe(tileOf(root, gallery.at(2)));
    });
  });

  it('selects nothing when a comparison ends', async () => {
    const { gallery, frames, router } = await setup();
    frames.emit({ kind: 'open', id: gallery.at(0).id, against: gallery.at(1).id });
    await until(() => {
      expect(router.currentRoute.value.query.vs).toBe(gallery.at(1).id);
    });

    press('Escape');
    await until(() => {
      expect(router.currentRoute.value.query.frame).toBeUndefined();
    });
    expect(frames.selected).toEqual([]);
  });
});

describe('a key from a button outside the gallery', () => {
  /** A control of another panel that keeps focus after a press. */
  function outsideButton(): HTMLButtonElement {
    const button = document.createElement('button');
    document.body.append(button);
    button.focus();
    return button;
  }

  it('does not act on the frames selected before: Del trashes nothing', async () => {
    const { gallery, root, frames } = await setup();
    click(tileOf(root, gallery.at(0)));
    press('Delete', {}, outsideButton());
    await until(() => {
      expect(frames.selected).toEqual([gallery.at(0).id]);
    });
    expect(gallery.calls.trash).toEqual([]);
    expect(tilesOf(root)).toHaveLength(8);
  });
});
