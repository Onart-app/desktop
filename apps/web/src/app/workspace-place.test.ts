import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import type { StudioClient } from '../shared/api/index.ts';

import { fakeWorkspace } from '../testing/fake-workspaces.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { hintOf } from '../testing/hint.ts';
import { fakeSettings } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';

import { click, need } from './gallery-harness.ts';
import { menuRow, menuRows, openProjects, useProjectsHarness } from './projects-harness.ts';

useProjectsHarness();

afterEach(() => {
  Reflect.deleteProperty(window, 'onartShell');
});

// The «Місце» row of the workspace's settings popover: the place in force, «Змінити…» through the shell's
// folder dialog and «Як усталено» while the user's own place is set.

const GALLERY = 'E:\\Art';

/** A projects studio that also answers `settings.get` with the gallery in force. */
function withGallery() {
  const world = fakeProjectsStudio();
  const base = world.studio.client as unknown as Record<string, Record<string, unknown>>;
  world.studio.client = {
    ...base,
    settings: {
      ...base.settings,
      get: () =>
        Promise.resolve({
          ...fakeSettings(),
          pathsInForce: { engine: 'E:\\engines', models: 'E:\\models', gallery: GALLERY },
          networkInForce: { lan: true, port: 9240, phoneUrls: [], pinned: false },
        }),
    },
  } as unknown as StudioClient;
  return world;
}

const row = (): HTMLElement => need(document.body, '[data-testid="workspace-place"]');
/** «Як усталено» works: its slot is always in the row, but it answers only with the user's own place. */
const resetWorks = (): boolean =>
  document.querySelector('[data-testid="workspace-place-reset"]:not(:disabled)') !== null;
/** The row's hint (a tooltip on the button or the line that holds the path). */
const pathTitle = async (): Promise<string | undefined> =>
  hintOf(need(row(), '[data-testid="workspace-place-path"]').parentElement ?? document.body);

async function openPopover(root: ParentNode): Promise<void> {
  click(need(root, '[data-testid="workspace-head-mark"]'));
  await until(() => {
    expect(document.querySelector('[data-testid="workspace-look"]')).not.toBeNull();
  });
}

describe('the workspace place row', () => {
  it('asks the folder dialog at the current place, stores the chosen folder, and goes back to the default with «Як усталено»', async () => {
    const world = withGallery();
    const { studio } = world;
    const asked: unknown[][] = [];
    Reflect.set(window, 'onartShell', {
      startDrag: () => Promise.resolve({ ok: true }),
      reveal: () => Promise.resolve({ ok: true }),
      pickFolder: (...args: unknown[]) => {
        asked.push(args);
        return Promise.resolve('E:\\Fern');
      },
    });
    const { root } = await openProjects(world);
    await openPopover(root);
    expect(resetWorks()).toBe(false);

    click(await until(() => need(row(), '[data-testid="workspace-place-change"]')));

    await until(() => {
      expect(studio.workspaceCalls.placed).toEqual([{ id: MAIN_WORKSPACE_ID, root: 'E:\\Fern' }]);
    });
    expect(asked).toEqual([['place', GALLERY]]);
    await until(() => {
      expect(need(row(), '[data-testid="workspace-place-path"]').textContent).toContain('E:\\Fern');
    });
    expect(await pathTitle()).toContain('E:\\Fern');

    click(need(row(), '[data-testid="workspace-place-reset"]'));
    await until(() => {
      expect(studio.workspaceCalls.placed.at(-1)).toEqual({ id: MAIN_WORKSPACE_ID, root: null });
    });
    // the reset button is gone with the own place: the focus stays inside the popover, on «Змінити…»
    await until(() => {
      expect(resetWorks()).toBe(false);
    });
    expect(document.activeElement).toBe(need(row(), '[data-testid="workspace-place-change"]'));

    // the change and the reset said the same words, so they are one toast: its «Скасувати» undoes both, the reset first (the own place
    // is back for a moment) and then the change (the default again)
    const toasts = [...document.body.querySelectorAll('.c-toast')];
    expect(toasts).toHaveLength(1);
    click(need(toasts.at(-1) ?? document.body, 'button'));
    await until(() => {
      expect(studio.workspaceCalls.placed.slice(-2)).toEqual([
        { id: MAIN_WORKSPACE_ID, root: 'E:\\Fern' },
        { id: MAIN_WORKSPACE_ID, root: null },
      ]);
    });
  });

  it('«Скасувати» goes back on the workspace that was changed, after another one came on screen', async () => {
    const world = withGallery();
    const { studio } = world;
    studio.workspaces.push(fakeWorkspace('Work', 1));
    Reflect.set(window, 'onartShell', {
      startDrag: () => Promise.resolve({ ok: true }),
      reveal: () => Promise.resolve({ ok: true }),
      pickFolder: () => Promise.resolve('E:\\Fern'),
    });
    const { root } = await openProjects(world);
    await openPopover(root);
    click(await until(() => need(row(), '[data-testid="workspace-place-change"]')));
    const undo = await until(() => need(document.body, '.c-toast button'));

    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows()).toContain('Work');
    });
    click(menuRow('Work'));
    await until(() => {
      expect(need(root, '[data-testid="workspace-head"]').textContent).toContain('Work');
    });

    click(undo);
    await until(() => {
      expect(studio.workspaceCalls.placed.at(-1)).toEqual({ id: MAIN_WORKSPACE_ID, root: null });
    });
  });
});
