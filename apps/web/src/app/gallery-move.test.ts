import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../shared/i18n/index.ts';
import { clearToasts } from '../shared/ui/index.ts';
import { fakeFrame } from '../testing/fake-gallery.ts';
import { fakeProject } from '../testing/fake-studio.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { fakeWorkspace } from '../testing/fake-workspaces.ts';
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
import { until } from '../testing/until.ts';

/**
 * Frames between projects: the row «Перемістити…» of the frame menu and its key M open the project picker (the last used on top);
 * a pick moves at once with the toast and its undo, and the picker's last row opens the dialog where frames go (the workspace on
 * screen chosen, then the project). «Відновити» from the trash asks for the project in the dialog.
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
});

const SECOND = 'Second';
const MOON = 'Moon';
const LONG_NAME = 'Дуже довга назва проєкту для перевірки ширини меню'.padEnd(64, '!');

/** Sandbox, «Банер» (two frames, one in the trash), «Постер» (one), and a project with a 64-character name. */
async function open(path: 'banner' | 'favorites' | 'trash', tiles: number, withSecond = false) {
  const world = fakeProjectsStudio();
  const long = fakeProject('long', LONG_NAME);
  world.studio.projects.push(long);
  // a second workspace with a project of its own
  const other = fakeWorkspace(SECOND, 1);
  const moon = fakeProject('moon', MOON, other.id);
  if (withSecond) {
    world.studio.workspaces.push(other);
    world.studio.projects.push(moon);
  }
  world.gallery.frames.push(fakeFrame({ projectId: long.id, status: 'trashed' }));
  if (path === 'favorites') {
    world.gallery.frames = world.gallery.frames.map((frame) => ({
      ...frame,
      favorite: true,
    }));
  }
  const target = { banner: `/p/${world.banner.id}`, favorites: '/favorites', trash: '/trash' }[
    path
  ];
  const one = await mountGallery(world.studio, target);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(tiles);
  });
  return { ...world, long, moon, ...one };
}

const rows = (): string[] =>
  [...document.querySelectorAll('.c-menu__label')].map((label) => label.textContent.trim());
const row = (label: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[data-menu-row]')].find(
    (item) => item.querySelector('.c-menu__label')?.textContent.trim() === label,
  );
  if (found === undefined) {
    throw new Error(`no menu row ${label}`);
  }
  return found;
};
const hover = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('mouseenter'));
};
const contextMenu = (tile: Element): void => {
  tile.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
};
const dialog = (): HTMLElement | null => document.body.querySelector('[role="alertdialog"]');
const settle = async (): Promise<void> => {
  await nextTick();
  await nextTick();
};

const cell = (label: string): HTMLElement => {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="alertdialog"] .c-cell-select'),
  ].find((item) => item.querySelector('.c-cell-select__label')?.textContent.trim() === label);
  if (found === undefined) {
    throw new Error(`no cell ${label}`);
  }
  return found;
};
const confirmButton = (): HTMLElement => need(document.body, '[data-testid="confirm-action"]');
/** Waits for the project picker, whose last row opens the dialog where frames go. */
const pickerOpen = (): Promise<void> =>
  until(() => {
    expect(rows()).toContain(w().web.features.frameActions.moveElsewhere);
  });
/** Opens the dialog from the picker's last row. */
const toDialog = async (): Promise<void> => {
  await pickerOpen();
  click(row(w().web.features.frameActions.moveElsewhere));
};

describe('the dialog of «Перемістити…»', () => {
  it('the frame menu opens the picker without the frame’s own project, a pick moves the frame at once, and «Скасувати» brings it back', async () => {
    const { root, gallery, banner, poster } = await open('banner', 2);
    const frame = gallery.at(0);
    contextMenu(tileOf(root, frame));
    await until(() => {
      expect(rows()).toContain(w().web.features.frameActions.rows.move);
    });
    click(row(w().web.features.frameActions.rows.move));
    await pickerOpen();
    expect(rows()).toContain(poster.name);
    expect(rows()).not.toContain(banner.name);
    expect(dialog()).toBeNull();
    click(row(poster.name));

    await until(() => {
      expect(gallery.calls.move).toHaveLength(1);
    });
    expect(gallery.calls.move[0]).toEqual({ ids: [frame.id], projectId: poster.id });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.move.at(-1)).toEqual({ ids: [frame.id], projectId: banner.id });
    });
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
  });

  it('the key M opens it for the hovered tile, and Esc closes it without moving anything', async () => {
    const { root, gallery } = await open('banner', 2);
    hover(tileOf(root, gallery.at(0)));

    press('KeyM');
    await pickerOpen();
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Escape',
        code: 'Escape',
        bubbles: true,
        cancelable: true,
      }),
    );
    await until(() => {
      expect(rows()).not.toContain(w().web.features.frameActions.moveElsewhere);
    });
    expect(gallery.calls.move).toEqual([]);
  });

  it('moves a selection from several projects into a picked project and undoes each frame back to its own', async () => {
    const { root, gallery, banner, poster, sandbox } = await open('favorites', 3);
    const fromBanner = gallery.frames.filter((frame) => frame.projectId === banner.id);
    const fromPoster = gallery.frames.filter(
      (frame) => frame.projectId === poster.id && frame.status === 'active',
    );
    const [first, second] = [fromBanner[0], fromPoster[0]];
    if (first === undefined || second === undefined) {
      throw new Error('a frame of each project');
    }
    click(tileOf(root, first));
    click(tileOf(root, second), { ctrlKey: true });

    press('KeyM');
    await pickerOpen();
    click(row('Sandbox'));

    await until(() => {
      expect(gallery.calls.move).toEqual([{ ids: [first.id, second.id], projectId: sandbox.id }]);
    });
    // the toast comes after the answer, which a move in calls reads a few turns later than the call is recorded
    await until(() => {
      expect(document.body.querySelector('.c-toast__undo')).not.toBeNull();
    });
    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(gallery.calls.move.slice(1)).toEqual([
        { ids: [first.id], projectId: banner.id },
        { ids: [second.id], projectId: poster.id },
      ]);
    });
  });

  it('moves into a project of another workspace and says where the frame went', async () => {
    const { root, gallery, moon } = await open('banner', 2, true);
    const frame = gallery.at(0);
    hover(tileOf(root, frame));
    press('KeyM');
    await toDialog();
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    // the workspace on screen is chosen, and can be changed
    expect(cell(w().web.features.frameActions.workspaceLabel).textContent).toContain(
      w().web.shared.lib.seedNames.mainWorkspace,
    );
    click(cell(w().web.features.frameActions.workspaceLabel));
    await until(() => {
      expect(rows()).toEqual([w().web.shared.lib.seedNames.mainWorkspace, SECOND]);
    });
    click(row(SECOND));
    await until(() => {
      expect(cell(w().web.features.frameActions.collectionLabel).textContent).toContain(MOON);
    });

    click(confirmButton());

    await until(() => {
      expect(gallery.calls.move).toEqual([{ ids: [frame.id], projectId: moon.id }]);
    });
    await until(() => {
      expect(document.body.textContent).toContain(`«${SECOND}» / «${MOON}»`);
    });
  });
});

describe('a move that cannot happen', () => {
  it('a move refused because a job reads the frame keeps the tile where it is', async () => {
    const { root, gallery, poster } = await open('banner', 2);
    gallery.moveRefusal = 'in-use';
    hover(tileOf(root, gallery.at(0)));
    press('KeyM');
    await pickerOpen();
    click(row(poster.name));

    await until(() => {
      expect(gallery.calls.move).toHaveLength(1);
    });
    await settle();
    expect(tilesOf(root)).toHaveLength(2);
  });
});

describe('«Відновити» from the trash asks for the project', () => {
  it('restores into another project when the choice is changed, and says so to the studio', async () => {
    const { root, gallery, poster } = await open('trash', 2);
    const frame = gallery.frames.find((one) => one.status === 'trashed');
    if (frame === undefined) {
      throw new Error('a trashed frame');
    }
    hover(tileOf(root, frame));
    press('KeyU');
    await until(() => {
      expect(dialog()).not.toBeNull();
    });

    click(need(document.body, '[role="alertdialog"] .c-cell-select'));
    await until(() => {
      expect(rows()).toContain(poster.name);
    });
    click(row(poster.name));
    await settle();
    // the pick sends the focus to «Відновити», so Enter confirms the changed target at once
    const action = need(document.body, '[data-testid="confirm-action"]');
    await until(() => {
      expect(document.activeElement).toBe(action);
    });
    click(action);

    await until(() => {
      expect(gallery.calls.restoreInto).toEqual([{ ids: [frame.id], projectId: poster.id }]);
    });
  });

  it('defaults to «На свої місця» for frames of several projects, and sends each home', async () => {
    const { root, gallery } = await open('trash', 2);
    const trashed = gallery.frames.filter((one) => one.status === 'trashed');
    expect(new Set(trashed.map((one) => one.projectId)).size).toBe(2);
    click(tileOf(root, trashed[0] ?? gallery.at(0)));
    click(tileOf(root, trashed[1] ?? gallery.at(0)), { ctrlKey: true });

    press('KeyU');

    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    click(need(document.body, '[data-testid="confirm-action"]'));
    await until(() => {
      expect(gallery.calls.restoreInto).toHaveLength(1);
    });
    expect(gallery.calls.restoreInto[0]?.projectId).toBeUndefined();
    expect(gallery.calls.restoreInto[0]?.ids).toHaveLength(2);
  });

  it('closes on Esc and restores nothing', async () => {
    const { root, gallery } = await open('trash', 2);
    const frame = gallery.frames.find((one) => one.status === 'trashed');
    if (frame === undefined) {
      throw new Error('a trashed frame');
    }
    hover(tileOf(root, frame));
    press('KeyU');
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
    expect(gallery.calls.restoreInto).toEqual([]);
  });
});

describe('the project picker', () => {
  it('puts the project last moved into on top of the next one', async () => {
    const { root, gallery, poster } = await open('banner', 2);
    hover(tileOf(root, gallery.at(0)));
    press('KeyM');
    await pickerOpen();
    expect(rows()[0]).not.toBe(poster.name);
    click(row(poster.name));
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    clearToasts();

    hover(tileOf(root, gallery.at(1)));
    press('KeyM');
    await pickerOpen();

    expect(gallery.calls.move[0]?.projectId).toBe(poster.id);
    expect(rows()[0]).toBe(poster.name);
  });
});
