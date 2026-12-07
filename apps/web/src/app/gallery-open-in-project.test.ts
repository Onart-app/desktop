import { describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeCollection } from '../testing/fake-collections.ts';
import { fakeFrame } from '../testing/fake-gallery.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click, scrollTo, tileOf } from './gallery-harness.ts';
import {
  menuRow,
  menuRows,
  openProjects,
  rightClick,
  toastText,
  useProjectsHarness,
} from './projects-harness.ts';

/**
 * «Відкрити в колекції»: in «Обране» and a collection's view, whose frames come from several projects, the frame menu opens the
 * frame's own project with that frame selected and in view, a new history entry so Back returns; a project's own view has no such row.
 */
useProjectsHarness();

const ROW = w().web.features.frameActions.rows.openInCollection;

describe('opening a frame in its project', () => {
  it('opens the project of a frame of a collection, with the frame selected, and Back returns to the collection', async () => {
    const world = fakeProjectsStudio();
    const made = fakeCollection('Стилі');
    world.studio.collections.push(made);
    const { root, gallery, studio, router, frames, poster } = await openProjects(world);
    const inside = [gallery.at(0), gallery.at(3)];
    studio.collectionMembers[made.id] = inside.map((frame) => frame.id);
    await router.push({ name: 'collection', params: { collectionId: made.id } });
    const target = inside[1] ?? gallery.at(3);
    await until(() => {
      expect(tileOf(root, target)).toBeDefined();
    });

    rightClick(tileOf(root, target));
    await until(() => {
      expect(menuRows()).toContain(ROW);
    });
    click(menuRow(ROW));

    await until(() => {
      expect(router.currentRoute.value.params.projectId).toBe(poster.id);
    });
    await until(() => {
      expect(frames.selected).toEqual([target.id]);
    });
    expect(router.currentRoute.value.query.frame).toBeUndefined();
    router.back();
    await until(() => {
      expect(router.currentRoute.value.name).toBe('collection');
    });
  });

  it('pages on until a frame far down the project comes, then selects it', async () => {
    const world = fakeProjectsStudio();
    const { root, gallery, router, frames, poster } = await openProjects(world);
    // a card's main, asked for from a version of it, which has no tile
    const version = fakeFrame({ projectId: poster.id });
    const deep = fakeFrame({ projectId: poster.id, favorite: true, cardId: version.id });
    const crowd = Array.from({ length: 130 }, () => fakeFrame({ projectId: poster.id }));
    // newest first: the frame sits behind the first page of 100
    gallery.frames = [...crowd, deep];
    await router.push({ name: 'favorites' });
    await until(() => {
      expect(root.querySelector('[data-tile-key]')).not.toBeNull();
    });
    frames.emit({ kind: 'open-in-project', card: version.id, projectId: poster.id });

    await until(() => {
      expect(frames.selected).toEqual([deep.id]);
    });
    expect(router.currentRoute.value.params.projectId).toBe(poster.id);
  });

  it('says so in one toast when the frame is not in the project', async () => {
    const world = fakeProjectsStudio();
    const { root, gallery, router, frames, poster } = await openProjects(world);
    gallery.frames = gallery.frames.map((frame) => ({ ...frame, favorite: true }));
    await router.push({ name: 'favorites' });
    await until(() => {
      expect(root.querySelector('[data-tile-key]')).not.toBeNull();
    });
    // a card the project's list does not hold
    frames.emit({
      kind: 'open-in-project',
      card: fakeFrame({ projectId: poster.id }).id,
      projectId: poster.id,
    });

    await until(() => {
      expect(toastText()).toContain(w().web.widgets.cGallery.revealMissing);
    });
    expect(router.currentRoute.value.params.projectId).toBe(poster.id);
    expect(frames.selected).toEqual([]);
  });

  it('asks a next page that keeps failing a bounded number of times', async () => {
    vi.useFakeTimers();
    try {
      const world = fakeProjectsStudio();
      world.gallery.frames = Array.from({ length: 130 }, () =>
        fakeFrame({ projectId: world.poster.id, favorite: true }),
      );
      // the studio is down for every page after the first
      const frameApi = world.studio.client.frames as unknown as Record<string, unknown>;
      const list = frameApi.list as (input: { cursor?: string }) => Promise<unknown>;
      let failedAsks = 0;
      frameApi.list = (input: { cursor?: string }) => {
        if (input.cursor === undefined) {
          return list(input);
        }
        failedAsks += 1;
        return Promise.reject(new Error('the backend is down'));
      };
      const { root, gallery, router } = await openProjects(world);
      await router.push({ name: 'favorites' });
      const first = gallery.at(0);
      await until(() => {
        expect(tileOf(root, first)).toBeDefined();
      });
      // the user scrolls to the end of the first page: the next one is asked for, and once more after its failure
      scrollTo(root, 1_000_000);
      await until(() => {
        expect(failedAsks).toBeGreaterThanOrEqual(2);
      });
      // turns of the fake clock: a loop of asks would fill them
      for (let turn = 0; turn < 50; turn += 1) {
        await vi.advanceTimersByTimeAsync(10);
      }
      expect(failedAsks).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
