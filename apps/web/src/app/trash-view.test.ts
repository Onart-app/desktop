import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { fakeFrame, fakeId, makeFakeGallery } from '../testing/fake-gallery.ts';
import { fakeProject } from '../testing/fake-studio.ts';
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
import type { Project } from '@onart/contracts';
import { setHost } from '../testing/host.ts';
import { until } from '../testing/until.ts';

/**
 * «Кошик»: the row in the left panel, the view of every project's trashed frames, put back, delete
 * for good with its one question, «Очистити кошик», and what a guest on the Wi-Fi does not get.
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
  vi.restoreAllMocks();
  localStorage.clear();
  for (const leftover of document.body.querySelectorAll('[role="alertdialog"]')) {
    leftover.remove();
  }
  setHost('localhost');
});

/** Two projects' worth of frames: 3 trashed (two projects), 1 purged, 2 active. Newest first, as the studio lists them. */
const world = () => {
  const gallery = makeFakeGallery();
  const first = gallery.studio.projects[0]?.id ?? '';
  const banner = fakeProject('banner', 'Banner');
  gallery.studio.projects.push(banner);
  const second = banner.id;
  gallery.frames = [
    fakeFrame({ projectId: first, status: 'trashed', prompt: 'trashed-a' }),
    fakeFrame({ projectId: second, status: 'trashed', prompt: 'trashed-b' }),
    fakeFrame({ projectId: first, status: 'active', prompt: 'active-a' }),
    fakeFrame({ projectId: first, status: 'purged', prompt: 'purged-a' }),
    fakeFrame({ projectId: second, status: 'trashed', prompt: 'trashed-c', vote: 'like' }),
    fakeFrame({ projectId: first, status: 'active', prompt: 'active-b' }),
  ];
  return { gallery, first, second };
};

/** Opens the SPA on `path` and waits for `tiles` tiles. */
async function open(path: string, tiles: number) {
  const { gallery, first } = world();
  const one = await mountGallery(gallery.studio, path === '/trash' ? path : `/p/${first}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(tiles);
  });
  return { gallery, ...one };
}

const dialog = (): HTMLElement | null => document.body.querySelector('[role="alertdialog"]');
const hover = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('mouseenter'));
};
const contextMenu = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
};

describe('the «Кошик» row of the left panel', () => {
  it('follows the trash live: a frame that goes to the trash is trashed on the studio', async () => {
    const { gallery, root } = await open('/p', 2);

    // the user trashes a frame with Del, as in any project
    hover(tileOf(root, gallery.at(2)));
    press('Delete');
    await until(() => {
      expect(gallery.calls.trash).toEqual([[gallery.at(2).id]]);
    });
  });
});

describe('the trash view: put back', () => {
  it('puts a frame back from its tile after the question where to', async () => {
    const { gallery, root } = await open('/trash', 3);
    const frame = gallery.at(0);
    hover(tileOf(root, frame));

    click(need(tileOf(root, frame), '[aria-label="Відновити"]'));
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    expect(gallery.calls.restore).toEqual([]);
    click(need(document.body, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(gallery.calls.restore).toEqual([[frame.id]]);
    });
  });
});

describe('delete for good', () => {
  it('asks once from the menu; Esc cancels and nothing is deleted', async () => {
    const { gallery, root } = await open('/trash', 3);
    const frame = gallery.at(0);
    contextMenu(tileOf(root, frame));
    await until(() => {
      expect(document.querySelector('.c-menu__item_danger')).not.toBeNull();
    });

    click(need(document.body, '.c-menu__item_danger'));

    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => {
      expect(dialog()).toBeNull();
    });
    expect(gallery.calls.purge).toEqual([]);
    expect(tilesOf(root)).toHaveLength(3);
  });

  it('deletes after the confirm, and the studio was told the ids', async () => {
    const { gallery, root } = await open('/trash', 3);
    const frame = gallery.at(1);
    hover(tileOf(root, frame));
    click(need(tileOf(root, frame), '[aria-label="Видалити назавжди"]'));
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    expect(gallery.calls.purge).toEqual([]);

    click(need(document.body, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(gallery.calls.purge).toEqual([{ ids: [frame.id] }]);
      expect(tilesOf(root)).toHaveLength(2);
    });
  });

  it('takes Del on the hovered tile for «Видалити назавжди», and ignores the keys of what a trashed frame cannot do', async () => {
    const { gallery, root, intents } = await open('/trash', 3);
    hover(tileOf(root, gallery.at(0)));

    press('KeyP');
    press('KeyR');
    press('Digit2');
    expect(intents).toEqual([]);
    expect(gallery.calls.vote).toEqual([]);
    expect(dialog()).toBeNull();

    press('Delete');
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    expect(gallery.calls.trash).toEqual([]);
  });

  it('asks about all the selected frames at once from the selection bar, and purges them', async () => {
    const { gallery, root } = await open('/trash', 3);
    click(tileOf(root, gallery.at(0)));
    click(tileOf(root, gallery.at(1)), { ctrlKey: true });

    const bar = await until(() => need(root, '.c-gallery-selection-bar'));
    click(need(bar, '[aria-label="Видалити назавжди"]'));
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    click(need(document.body, '[data-testid="confirm-action"]'));
    await until(() => {
      expect(gallery.calls.purge).toEqual([{ ids: [gallery.at(0).id, gallery.at(1).id] }]);
    });
  });

  it('restores the selection from the bar', async () => {
    const { gallery, root } = await open('/trash', 3);
    click(tileOf(root, gallery.at(0)));
    click(tileOf(root, gallery.at(1)), { ctrlKey: true });

    click(
      need(await until(() => need(root, '.c-gallery-selection-bar')), '[aria-label="Відновити"]'),
    );
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    click(need(document.body, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(gallery.calls.restore).toEqual([[gallery.at(0).id, gallery.at(1).id]]);
    });
  });

  it('restores a frame of a deleted project only after a project is picked, and the tile says where it came from', async () => {
    const gallery = makeFakeGallery();
    const orphan = fakeFrame({
      projectId: fakeId('prj', 8),
      status: 'trashed',
      projectDeleted: true,
      projectName: 'Old',
    });
    gallery.frames = [orphan];
    const { root } = await mountGallery(gallery.studio, '/trash').then((one) => {
      mounted.push(one);
      return one;
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    expect(tileOf(root, orphan).getAttribute('aria-label')).toContain(
      w().web.entities.frame.fromDeletedCollection('Old'),
    );

    hover(tileOf(root, orphan));
    click(need(tileOf(root, orphan), '[aria-label="Відновити"]'));
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    expect(need(document.body, '[data-testid="confirm-action"]').hasAttribute('disabled')).toBe(
      true,
    );
    expect(dialog()?.textContent).not.toContain(w().web.features.frameActions.backHome);
    // the choice still to make says so, not «немає»
    expect(dialog()?.textContent).toContain(w().common.chooseCollection);
    expect(dialog()?.textContent).not.toContain(w().web.entities.helpers.none);
    expect(gallery.calls.restore).toEqual([]);
  });

  it('names a project made by «Відновити» free across the studio, past a name another workspace holds', async () => {
    const gallery = makeFakeGallery();
    const home = gallery.studio.projects[0]?.id ?? '';
    gallery.studio.projects.push({
      ...fakeProject('nova-kolektsiia', w().web.entities.project.newCollection),
      workspaceId: fakeId('wsp', 2) as Project['workspaceId'],
    });
    const frame = fakeFrame({ projectId: home, status: 'trashed' });
    gallery.frames = [frame];
    const { root } = await mountGallery(gallery.studio, '/trash').then((one) => {
      mounted.push(one);
      return one;
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });

    hover(tileOf(root, frame));
    click(need(tileOf(root, frame), '[aria-label="Відновити"]'));
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    click(need(document.body, '[role="alertdialog"] .c-cell-select'));
    const made = await until(() => {
      const found = [...document.querySelectorAll<HTMLElement>('[data-menu-row]')].find(
        (row) =>
          row.querySelector('.c-menu__label')?.textContent.trim() ===
          w().web.entities.project.newCollection,
      );
      expect(found).toBeDefined();
      return found;
    });
    click(made ?? root);
    await until(() => {
      expect(dialog()?.textContent).toContain(w().web.entities.project.newCollection);
    });
    click(need(document.body, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(gallery.studio.added).toHaveLength(1);
    });
    expect(gallery.studio.added[0]).toMatchObject({
      name: `${w().web.entities.project.newCollection} 2`,
    });
  });

  it('empties the whole trash with «Очистити кошик» after one question, and purges exactly the frames it counted', async () => {
    const { gallery, root } = await open('/trash', 3);

    click(need(root, '[data-testid="empty-trash"]'));

    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    expect(gallery.calls.purge).toEqual([]);
    click(need(document.body, '[data-testid="confirm-action"]'));

    // exactly the frames the question counted, never «all»: a frame trashed meanwhile stays
    await until(() => {
      expect(gallery.calls.purge).toEqual([
        { ids: [gallery.at(0).id, gallery.at(1).id, gallery.at(4).id] },
      ]);
    });
  });

  it('«Очистити кошик» purges the counted frames whose drive is there and names the one whose drive is not', async () => {
    const { gallery, root } = await open('/trash', 3);
    const lost = gallery.at(1).id;
    gallery.purgeUnreachable = [lost];

    click(need(root, '[data-testid="empty-trash"]'));
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    click(need(document.body, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(gallery.calls.purge).toEqual([
        { ids: [gallery.at(0).id, lost, gallery.at(4).id] },
        { ids: [gallery.at(0).id, gallery.at(4).id] },
      ]);
    });
    expect(gallery.frames.find((frame) => frame.id === lost)?.status).toBe('trashed');
    await until(() => {
      expect(toasts.at(-1)?.text).toBe(
        w().web.features.frameActions.left(
          1,
          w().web.shared.lib.conflictLines.unreachable.toLowerCase(),
        ),
      );
    });
    expect(toasts.at(-1)?.action?.label).toBe(w().web.shared.lib.conflictLines.forgetOnly);
  });
});

describe('a guest on the Wi-Fi (the server refuses the purge to another device)', () => {
  it('can put frames back but has no way to delete them for good', async () => {
    setHost('192.168.1.20');
    const { gallery, root } = await open('/trash', 3);

    hover(tileOf(root, gallery.at(0)));
    press('Delete');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(dialog()).toBeNull();
    expect(gallery.calls.purge).toEqual([]);
  });
});
