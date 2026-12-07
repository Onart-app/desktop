import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeWorkspace } from '../testing/fake-workspaces.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click, need } from './gallery-harness.ts';
import {
  menuRow,
  menuRows,
  key,
  names,
  openProjects,
  rightClick,
  rowOf,
  typeInto,
  useProjectsHarness,
} from './projects-harness.ts';

useProjectsHarness();

// The workspaces in the panel: the head names the workspace on screen and follows the studio's events, the favourite
// and trashed counts ask for it, and a project moves to another workspace with a toast that moves it back.

const AT = '2026-10-29T10:00:00.000Z';

/** The projects world with a second workspace, «Робота», empty. */
function twoWorkspaces() {
  const world = fakeProjectsStudio();
  const work = fakeWorkspace('Work', 1);
  world.studio.workspaces.push(work);
  return { ...world, work };
}

const headText = (root: ParentNode): string =>
  root.querySelector('[data-testid="workspace-head"]')?.textContent.trim() ?? '';

describe('the workspace in the panel', () => {
  it('names the workspace on screen, counts its favourite and trashed frames, and follows workspace.changed', async () => {
    const world = twoWorkspaces();
    const { root, studio, gallery } = await openProjects(world);

    await until(() => {
      expect(headText(root)).toBe(w().web.shared.lib.seedNames.mainWorkspace);
    });
    expect(gallery.calls.framesList).toContainEqual(
      expect.objectContaining({ favorite: true, workspaceId: MAIN_WORKSPACE_ID }),
    );
    expect(gallery.calls.framesList).toContainEqual(
      expect.objectContaining({ trashed: true, workspaceId: MAIN_WORKSPACE_ID }),
    );

    studio.workspaces = studio.workspaces.map((one) =>
      one.id === MAIN_WORKSPACE_ID ? { ...one, name: 'Home' } : one,
    );
    studio.emit({
      id: 9000,
      type: 'workspace.changed',
      at: AT,
      data: { id: MAIN_WORKSPACE_ID },
    });

    await until(() => {
      expect(headText(root)).toBe('Home');
    });
  });

  it('moves a project to another workspace from its menu and moves it back with «Скасувати»', async () => {
    const world = twoWorkspaces();
    const { root, studio, poster, work } = await openProjects(world);

    rightClick(rowOf(root, poster.id));
    await until(() => {
      expect(menuRows()).toContain(w().web.widgets.cProjectsPanel.menu.moveToWorkspace);
    });
    click(menuRow(w().web.widgets.cProjectsPanel.menu.moveToWorkspace));
    await until(() => {
      expect(menuRows()).toContain('Work');
    });
    click(menuRow('Work'));

    await until(() => {
      expect(studio.workspaceCalls.moved).toEqual([{ projectId: poster.id, workspaceId: work.id }]);
    });
    await until(() => {
      expect(names(root)).toEqual(['Sandbox', 'Banner']);
    });

    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(studio.workspaceCalls.moved.at(-1)).toEqual({
        projectId: poster.id,
        workspaceId: MAIN_WORKSPACE_ID,
      });
    });
    await until(() => {
      expect(names(root)).toEqual(['Sandbox', 'Banner', 'Poster']);
    });
  });

  it('shows the workspace picked in the head menu: the route leaves a project of the old one for the first of the new one', async () => {
    const world = twoWorkspaces();
    const { root, studio, router, poster, work } = await openProjects(world);
    const moved = { ...poster, workspaceId: work.id };
    studio.projects = studio.projects.map((one) => (one.id === poster.id ? moved : one));
    studio.emit({ id: 9001, type: 'project.updated', at: AT, data: moved });
    await until(() => {
      expect(names(root)).toEqual(['Sandbox', 'Banner']);
    });

    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows()).toContain('Work');
    });
    click(menuRow('Work'));

    await until(() => {
      expect(router.currentRoute.value.params.projectId).toBe(poster.id);
    });
    await until(() => {
      expect(names(root)).toEqual(['Poster']);
    });
    expect(headText(root)).toBe('Work');
  });

  it('opens «Новий простір» in its settings popover with the name selected, and the gallery of the empty workspace says so instead of loading', async () => {
    const world = twoWorkspaces();
    const { root, studio, router } = await openProjects(world);

    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows()).toContain(w().web.entities.workspace.menu.newWorkspace);
    });
    click(menuRow(w().web.entities.workspace.menu.newWorkspace));

    await until(() => {
      expect(studio.workspaceCalls.added).toEqual([
        { name: `${w().web.entities.workspace.newName} 1` },
      ]);
    });
    const field = await until(
      () => need(document.body, '[data-testid="workspace-look"] input') as HTMLInputElement,
    );
    await until(() => {
      expect(document.activeElement).toBe(field);
      expect(field.selectionStart).toBe(0);
      expect(field.selectionEnd).toBe(field.value.length);
    });
    await until(() => {
      // a new workspace starts with an empty «Колекція», and the page opens on it
      expect(router.currentRoute.value.name).toBe('project');
      expect(names(root)).toEqual([w().web.shared.lib.seedNames.defaultProject]);
      expect(root.querySelector('.c-empty-state')?.textContent).toContain(
        w().web.widgets.cGallery.empty.project,
      );
    });
    expect(root.querySelector('.c-gallery__skeleton')).toBeNull();

    typeInto(field, 'Drafts');
    key(field, 'Enter');
    await until(() => {
      expect(studio.workspaceCalls.renamed).toHaveLength(1);
      expect(headText(root)).toBe('Drafts');
    });
  });
});
