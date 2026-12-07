import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useActStore } from '../shared/lib/index.ts';
import { fakeCollection } from '../testing/fake-collections.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click, need, tileOf, tilesOf } from './gallery-harness.ts';
import {
  key,
  menuRow,
  menuRows,
  openProjects,
  rightClick,
  toastText,
  typeInto,
  useProjectsHarness,
} from './projects-harness.ts';

/**
 * Collections: «До добірки…» in the frame menu puts frames into a collection of the workspace, «Нова добірка» makes one
 * at once and opens its name in the foot's row, a collection's view lists its frames, and the foot never holds more than a few rows.
 */
useProjectsHarness();

/** The foot's collection rows, by name (a row being renamed shows its field's text). */
const footNames = (root: ParentNode): string[] =>
  [...root.querySelectorAll('[data-collection-id]')].map((row) => {
    const input = row.querySelector('input');
    return (
      (input === null ? row.querySelector('.c-nav-row__name')?.textContent : input.value)?.trim() ??
      ''
    );
  });

describe('saving frames to a collection', () => {
  it('«Нова добірка» makes the collection at once, puts the frame in, and opens its name in the foot', async () => {
    const world = fakeProjectsStudio();
    const { root, gallery, studio } = await openProjects(world);
    const frame = gallery.at(0);

    rightClick(tileOf(root, frame));
    await until(() => {
      expect(menuRows()).toContain(w().web.features.frameActions.rows.collect);
    });
    click(menuRow(w().web.features.frameActions.rows.collect));
    await until(() => {
      expect(menuRows()).toEqual([w().web.entities.collection.newName]);
    });
    click(menuRow(w().web.entities.collection.newName));

    await until(() => {
      expect(studio.collectionCalls.put).toHaveLength(1);
    });
    expect(studio.collectionCalls.added.map((call) => call.name)).toEqual([
      w().web.entities.collection.newName,
    ]);
    expect(studio.collectionCalls.put[0]?.frameIds).toEqual([frame.id]);
    // the name is open for typing in the foot: renamed in place
    await until(() => {
      expect(root.querySelector('[data-collection-id] input')).not.toBeNull();
    });
    const input = need(root, '[data-collection-id] input') as HTMLInputElement;
    typeInto(input, 'Characters');
    key(input, 'Enter');
    await until(() => {
      expect(studio.collectionCalls.renamed).toHaveLength(1);
    });
    expect(studio.collectionCalls.renamed[0]?.name).toBe('Characters');
    await until(() => {
      expect(footNames(root)).toEqual(['Characters']);
    });
  });

  it('«Скасувати» of «Нова добірка» takes the frame out and deletes the empty collection too; the redo makes it again', async () => {
    const world = fakeProjectsStudio();
    const { root, gallery, studio } = await openProjects(world);
    const frame = gallery.at(0);

    rightClick(tileOf(root, frame));
    await until(() => {
      expect(menuRows()).toContain(w().web.features.frameActions.rows.collect);
    });
    click(menuRow(w().web.features.frameActions.rows.collect));
    await until(() => {
      expect(menuRows()).toEqual([w().web.entities.collection.newName]);
    });
    click(menuRow(w().web.entities.collection.newName));
    await until(() => {
      expect(studio.collectionCalls.put).toHaveLength(1);
    });
    const [made] = studio.collections;

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(studio.collectionCalls.deleted).toEqual([{ id: made?.id }]);
    });
    expect(studio.collectionCalls.take[0]?.frameIds).toEqual([frame.id]);
    expect(studio.collections).toEqual([]);

    // the redo makes it again (a new id) and puts the frame back
    expect((await useActStore().flipLatest('redo')).kind).toBe('done');
    expect(studio.collections.map((one) => one.name)).toEqual([
      w().web.entities.collection.newName,
    ]);
    expect(studio.collectionCalls.put.at(-1)?.frameIds).toEqual([frame.id]);
    expect(studio.collectionCalls.put.at(-1)?.id).toBe(studio.collections[0]?.id);
  });

  it('keeps a new collection that has received other frames since: the undo only takes its own out', async () => {
    const world = fakeProjectsStudio();
    const { root, gallery, studio } = await openProjects(world);
    const [first, other] = [gallery.at(0), gallery.at(1)];

    rightClick(tileOf(root, first));
    await until(() => {
      expect(menuRows()).toContain(w().web.features.frameActions.rows.collect);
    });
    click(menuRow(w().web.features.frameActions.rows.collect));
    await until(() => {
      expect(menuRows()).toEqual([w().web.entities.collection.newName]);
    });
    click(menuRow(w().web.entities.collection.newName));
    await until(() => {
      expect(studio.collectionCalls.put).toHaveLength(1);
    });
    const [made] = studio.collections;
    studio.collectionMembers[made?.id ?? ''] = [
      ...(studio.collectionMembers[made?.id ?? ''] ?? []),
      other.id,
    ];

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(studio.collectionCalls.take).toHaveLength(1);
    });
    expect(studio.collectionCalls.deleted).toEqual([]);
    expect(studio.collections).toHaveLength(1);
  });

  it('puts into a collection that exists and takes the frame out again with «Скасувати»', async () => {
    const world = fakeProjectsStudio();
    const made = fakeCollection('Objects');
    world.studio.collections.push(made);
    const { root, gallery, studio } = await openProjects(world);
    const frame = gallery.at(0);

    rightClick(tileOf(root, frame));
    await until(() => {
      expect(menuRows()).toContain(w().web.features.frameActions.rows.collect);
    });
    click(menuRow(w().web.features.frameActions.rows.collect));
    await until(() => {
      expect(menuRows()).toEqual(['Objects', w().web.entities.collection.newName]);
    });
    click(menuRow('Objects'));
    await until(() => {
      expect(studio.collectionMembers[made.id]).toEqual([frame.id]);
    });
    await until(() => {
      expect(toastText()).toContain('Objects');
    });

    click(need(document.body, '.c-toast__undo'));

    await until(() => {
      expect(studio.collectionMembers[made.id]).toEqual([]);
    });
  });
});

describe("a collection's view", () => {
  it('lists the frames of the collection, whatever their project, and «Прибрати з добірки» takes one out', async () => {
    const world = fakeProjectsStudio();
    const made = fakeCollection('Styles');
    world.studio.collections.push(made);
    const { root, gallery, studio, router } = await openProjects(world);
    const inside = [gallery.at(0), gallery.at(3)];
    studio.collectionMembers[made.id] = inside.map((frame) => frame.id);

    await router.push({ name: 'collection', params: { collectionId: made.id } });

    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    expect(gallery.calls.framesList.at(-1)).toMatchObject({ collection: made.id });
    rightClick(tileOf(root, inside[0] ?? gallery.at(0)));
    await until(() => {
      expect(menuRows()).toContain(w().web.features.frameActions.rows.uncollect);
    });
    click(menuRow(w().web.features.frameActions.rows.uncollect));

    await until(() => {
      expect(studio.collectionCalls.take).toEqual([{ id: made.id, frameIds: [inside[0]?.id] }]);
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
  });

  it('leaves for a project when its collection is deleted', async () => {
    const world = fakeProjectsStudio();
    const made = fakeCollection('Temporary');
    world.studio.collections.push(made);
    const { studio, router } = await openProjects(world);
    await router.push({ name: 'collection', params: { collectionId: made.id } });
    await until(() => {
      expect(router.currentRoute.value.name).toBe('collection');
    });

    await studio.client.collections.delete({ id: made.id });

    await until(() => {
      expect(router.currentRoute.value.name).toBe('project');
    });
  });
});

describe('deleting a collection', () => {
  it('«Скасувати» makes it again with every member, the one in the trash too', async () => {
    const world = fakeProjectsStudio();
    const made = fakeCollection('People');
    world.studio.collections.push(made);
    const { root, gallery, studio } = await openProjects(world);
    const active = gallery.at(0);
    const trashed = gallery.at(1);
    trashed.status = 'trashed';
    studio.collectionMembers[made.id] = [active.id, trashed.id];

    await until(() => {
      expect(footNames(root)).toEqual(['People']);
    });
    rightClick(need(root, `[data-collection-id="${made.id}"]`));
    await until(() => {
      expect(menuRows()).toContain(w().common.delete);
    });
    click(menuRow(w().common.delete));
    await until(() => {
      expect(studio.collectionCalls.deleted).toEqual([{ id: made.id }]);
    });
    await until(() => {
      expect(toastText()).toContain('People');
    });

    click(need(document.body, '.c-toast__undo'));

    await until(() => {
      expect(studio.collections[0]?.name).toBe('People');
      expect(studio.collectionMembers[studio.collections[0]?.id ?? '']).toEqual([
        active.id,
        trashed.id,
      ]);
    });
  });

  it('«Скасувати» of deleting the open collection opens the collection it makes again', async () => {
    const world = fakeProjectsStudio();
    const made = fakeCollection('People');
    world.studio.collections.push(made);
    const { root, studio, router } = await openProjects(world);
    await router.push({ name: 'collection', params: { collectionId: made.id } });
    await until(() => {
      expect(router.currentRoute.value.name).toBe('collection');
    });

    rightClick(need(root, `[data-collection-id="${made.id}"]`));
    await until(() => {
      expect(menuRows()).toContain(w().common.delete);
    });
    click(menuRow(w().common.delete));
    await until(() => {
      expect(router.currentRoute.value.name).toBe('project');
    });
    click(need(document.body, '.c-toast__undo'));

    await until(() => {
      expect(studio.collections).toHaveLength(1);
      expect(router.currentRoute.value.name).toBe('collection');
    });
    const again = studio.collections[0];
    expect(again?.id).not.toBe(made.id);
    expect(router.currentRoute.value.params.collectionId).toBe(again?.id);
  });
});
