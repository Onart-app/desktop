import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts, toasts } from '../shared/ui/index.ts';
import { carryFromTile } from '../testing/carry.ts';
import { fakeProject } from '../testing/fake-studio.ts';
import { fakeWorkspace } from '../testing/fake-workspaces.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click, mountGallery, need, stubScrollArea, tilesOf } from './gallery-harness.ts';

import type { MountedGallery } from './gallery-harness.ts';

// Frames carried onto the workspace's head in the projects panel: the dialog where frames go opens with that workspace
// chosen — «Відновити» for frames from the trash, «Перемістити» for any other — and the head's own presses still work.

const SECOND = 'Second';
const MOON = 'Moon';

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

/** The projects studio with a second workspace «Другий» and its project «Місяць», opened at `path`. */
async function open(path: 'banner' | 'trash', panel: 'shown' | 'collapsed' = 'shown') {
  const world = fakeProjectsStudio();
  const other = fakeWorkspace(SECOND, 1);
  const moon = fakeProject('moon', MOON, other.id);
  world.studio.workspaces.push(other);
  world.studio.projects.push(moon);
  const one = await mountGallery(
    world.studio,
    path === 'banner' ? `/p/${world.banner.id}` : '/trash',
  );
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root).length).toBeGreaterThan(0);
  });
  // the tests' window is narrow: the panel stands collapsed to its mark until it is shown
  if (panel === 'shown') {
    click(need(one.root, 'button[aria-label="Показати колекції"]'));
  }
  return { ...world, other, moon, ...one };
}

const dialog = (): HTMLElement | null => document.body.querySelector('[role="alertdialog"]');
const cell = (label: string): HTMLElement => {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="alertdialog"] .c-cell-select'),
  ].find((item) => item.querySelector('.c-cell-select__label')?.textContent.trim() === label);
  if (found === undefined) {
    throw new Error(`no cell ${label}`);
  }
  return found;
};
const firstTile = (root: ParentNode): HTMLElement => {
  const tile = tilesOf(root)[0];
  if (tile === undefined) {
    throw new Error('no tile');
  }
  return tile;
};

describe('a frame dropped on the workspace', () => {
  it('opens «Перемістити» with the workspace on screen chosen, and a confirm moves it', async () => {
    const world = await open('banner');
    const carry = carryFromTile(firstTile(world.root));
    carry.over(need(world.root, '.c-workspace-head'));
    carry.release();

    await until(() => {
      expect(dialog()?.textContent).toContain(
        w().web.features.frameActions.placeQuestion(w().web.features.frameActions.verbMove, 1),
      );
    });
    expect(cell(w().web.features.frameActions.workspaceLabel).textContent).toContain(
      w().web.shared.lib.seedNames.mainWorkspace,
    );
    // the frame's own project is not offered, wherever the gallery holds the frame
    expect(cell(w().web.features.frameActions.collectionLabel).textContent).not.toContain(
      world.banner.name,
    );
    expect(world.gallery.calls.move).toEqual([]);

    click(need(document.body, '[data-testid="confirm-action"]'));
    await until(() => {
      expect(world.gallery.calls.move).toHaveLength(1);
    });
  });

  it('from the trash it opens «Відновити», and the workspace can be changed to restore into its project', async () => {
    const world = await open('trash');
    const carry = carryFromTile(firstTile(world.root));
    carry.over(need(world.root, '.c-workspace-head'));
    carry.release();

    await until(() => {
      expect(dialog()?.textContent).toContain(
        w().web.features.frameActions.placeQuestion(w().common.restore, 1),
      );
    });
    click(cell(w().web.features.frameActions.workspaceLabel));
    await until(() => {
      expect(document.body.textContent).toContain(SECOND);
    });
    const second = [...document.querySelectorAll<HTMLElement>('[data-menu-row]')].find((row) =>
      row.textContent.includes(SECOND),
    );
    click(second ?? need(document.body, '[data-menu-row]'));
    await until(() => {
      expect(cell(w().web.features.frameActions.collectionLabel).textContent).toContain(MOON);
    });
    click(need(document.body, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(world.gallery.calls.restoreInto).toHaveLength(1);
    });
    expect(world.gallery.calls.restoreInto[0]?.projectId).toBe(world.moon.id);
    await until(() => {
      expect(toasts.at(-1)?.text).toBe(
        `${w().web.features.frameActions.restored(w().web.shared.lib.plural.framesWord(1))}: «${SECOND}» / «${MOON}»`,
      );
    });
    expect(toasts.at(-1)?.undo).toBeDefined();
  });

  it('from the trash onto a project row it is restored there at once, with its toast and «Скасувати»', async () => {
    const world = await open('trash');
    const carry = carryFromTile(firstTile(world.root));
    carry.over(need(world.root, `[data-project-id="${world.poster.id}"]`));
    carry.release();

    await until(() => {
      expect(world.gallery.calls.restoreInto).toHaveLength(1);
    });
    expect(world.gallery.calls.restoreInto[0]?.projectId).toBe(world.poster.id);
    expect(world.gallery.calls.move).toEqual([]);
    expect(dialog()).toBeNull();
    await until(() => {
      expect(toasts.at(-1)?.text).toBe(
        `${w().web.features.frameActions.restored(w().web.shared.lib.plural.framesWord(1))}: «${world.poster.name}»`,
      );
    });
    expect(toasts.at(-1)?.undo).toBeDefined();
  });
});
