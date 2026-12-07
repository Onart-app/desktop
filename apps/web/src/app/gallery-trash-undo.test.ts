import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame, makeFakeGallery } from '../testing/fake-gallery.ts';
import { until } from '../testing/until.ts';
import {
  click,
  mountGallery,
  need,
  press,
  stubScrollArea,
  tileOf,
  tilesOf,
} from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

// The undo of «У кошик»: the studio keeps a restored frame's place, so the window writes no order, and the frames come back selected.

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

/** A gallery of three frames of the first project, opened on it; resolves once every tile is drawn. */
const setup = async () => {
  const gallery = makeFakeGallery();
  const project = gallery.studio.projects[0]?.id ?? '';
  gallery.frames = [0, 1, 2].map(() => fakeFrame({ projectId: project }));
  const one = await mountGallery(gallery.studio, `/p/${project}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(3);
  });
  return { gallery, ...one };
};

describe('the undo of a trash', () => {
  it('restores the frame and writes no order: the studio keeps its place', async () => {
    const { gallery, root, frames } = await setup();
    const middle = gallery.at(1);
    click(tileOf(root, middle));
    press('Delete');
    await until(() => {
      expect(gallery.calls.trash).toEqual([[middle.id]]);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.restore).toEqual([[middle.id]]);
      expect(tilesOf(root)).toHaveLength(3);
      expect(frames.selected).toEqual([middle.id]);
    });
    expect(gallery.calls.order).toEqual([]);
  });

  it('selects every frame of a series of trashes when the series is undone', async () => {
    const { gallery, root, frames } = await setup();
    const [first, , last] = [gallery.at(0), gallery.at(1), gallery.at(2)];
    for (const frame of [first, last]) {
      click(tileOf(root, frame));
      press('Delete');
      await until(() => {
        expect(gallery.calls.trash.at(-1)).toEqual([frame.id]);
      });
      // the cursor moves on to the neighbour: the next click selects the next frame to trash
      await until(() => {
        expect(frames.selected).not.toContain(frame.id);
      });
    }

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.restore).toHaveLength(2);
      expect([...frames.selected].sort()).toEqual([first.id, last.id].sort());
    });
  });
});
