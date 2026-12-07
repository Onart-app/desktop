import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useActStore } from '../shared/lib/index.ts';
import { carryFromTile } from '../testing/carry.ts';
import { fakeCollection } from '../testing/fake-collections.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { need, tilesOf } from './gallery-harness.ts';
import { openProjects, toastText, useProjectsHarness } from './projects-harness.ts';

/** Frames carried onto the foot of the projects panel: a collection, «Обране» and «Кошик» take them, each with its «Скасувати». */
useProjectsHarness();

const POSTERS = 'Posters';

/** The panel opened on «Банер» with a collection «Posters»; resolves once the first tile is drawn. */
async function setup() {
  const world = fakeProjectsStudio();
  world.studio.collections.push(fakeCollection(POSTERS));
  const one = await openProjects(world);
  await until(() => {
    expect(tilesOf(one.root).length).toBeGreaterThan(0);
  });
  const tile = tilesOf(one.root)[0];
  if (tile === undefined) {
    throw new Error('no tile');
  }
  return { ...one, tile };
}

describe('frames carried onto the foot', () => {
  it('put in the collection the row stands for, with an undo that takes them out', async () => {
    const { root, studio, tile } = await setup();
    await until(() => {
      expect(root.querySelector('[data-collection-id]')).not.toBeNull();
    });

    const carry = carryFromTile(tile);
    carry.over(need(root, '[data-collection-id]'));
    carry.release();

    await until(() => {
      expect(studio.collectionCalls.put).toHaveLength(1);
    });
    await until(() => {
      expect(toastText()).toContain(
        w().web.entities.collection.put(w().web.shared.lib.plural.framesWord(1), POSTERS),
      );
    });
    await useActStore().flipLatest('undo');
    expect(studio.collectionCalls.take).toHaveLength(1);
  });

  it('starred on «Обране», once, and a second drop of the same frame says it is there already', async () => {
    const { root, gallery, tile } = await setup();

    const first = carryFromTile(tile);
    first.over(need(root, '[data-testid="favorites"]'));
    first.release();
    await until(() => {
      expect(gallery.calls.favorite).toEqual([{ ids: [expect.any(String)], favorite: true }]);
    });
    // the star is out of sight, so the drop answers with a toast (and its undo) the first time too
    await until(() => {
      expect(toastText()).toContain(
        w().web.features.frameActions.favorited(w().web.shared.lib.plural.framesWord(1)),
      );
    });

    const second = carryFromTile(tilesOf(root)[0] ?? tile);
    second.over(need(root, '[data-testid="favorites"]'));
    second.release();
    await until(() => {
      expect(toastText()).toContain(
        w().web.entities.collection.alreadyIn(w().web.entities.project.favorites),
      );
    });
    expect(gallery.calls.favorite).toHaveLength(1);
  });

  it('sent to the trash on «Кошик», with an undo that restores them', async () => {
    const { root, gallery, tile } = await setup();

    const carry = carryFromTile(tile);
    carry.over(need(root, '[data-testid="trash"]'));
    carry.release();

    await until(() => {
      expect(gallery.calls.trash).toHaveLength(1);
    });
    await until(() => {
      expect(toastText()).toContain(w().web.widgets.cGallery.tile.inTrash);
    });
    await useActStore().flipLatest('undo');
    expect(gallery.calls.restore).toHaveLength(1);
  });
});
