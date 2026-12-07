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
  openProjects,
  rightClick,
  toastText,
  useProjectsHarness,
} from './projects-harness.ts';

useProjectsHarness();

// The order of the workspace menu: «Новий простір», every workspace in the user's order, «Анонімний сеанс»; a row's place is asked for by
// the same act the mouse's drop sends (`workspaces.order`), «Скасувати» puts it back, and the order is the studio's (the menu follows its event).

const AT = '2026-11-14T10:00:00.000Z';

/** «Основний», «Робота» and «Дім» in the user's order, the head menu closed. */
async function threeWorkspaces() {
  const world = fakeProjectsStudio();
  const work = fakeWorkspace('Work', -1);
  const home = fakeWorkspace('Home', -2);
  world.studio.workspaces.push(work, home);
  const opened = await openProjects(world);
  return { ...opened, work, home };
}

/** The values of the rows of the menu opened last (the row menu stands over the dropdown). */
const rowMenuValues = (): string[] =>
  [...document.querySelectorAll('[role="menu"]')]
    .slice(1, 2)
    .flatMap((menu) => [...menu.querySelectorAll('[data-menu-row]')])
    .map((row) => row.getAttribute('data-menu-value') ?? '');

describe('the order of the workspace menu', () => {
  it('reads «Новий простір», the workspaces in his order, «Анонімний сеанс»', async () => {
    const { root } = await threeWorkspaces();

    click(need(root, '[data-testid="workspace-head"]'));

    await until(() => {
      expect(menuRows()).toEqual([
        w().web.entities.workspace.menu.newWorkspace,
        w().web.shared.lib.seedNames.mainWorkspace,
        'Work',
        'Home',
        w().web.shared.lib.seedNames.anonymousWorkspace,
      ]);
    });
  });

  it('puts a workspace first from its own menu, keeps it after the studio’s event, and «Скасувати» takes it back', async () => {
    const { root, studio, work, home } = await threeWorkspaces();
    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows()).toContain('Home');
    });

    rightClick(menuRow('Home'));
    await until(() => {
      expect(rowMenuValues()).toContain('to-start');
    });
    click(need(document.body, '[data-menu-value="to-start"]'));

    await until(() => {
      expect(studio.workspaceCalls.ordered).toEqual([{ id: home.id, before: MAIN_WORKSPACE_ID }]);
    });
    studio.emit({ id: 9000, type: 'workspace.changed', at: AT, data: { id: home.id } });
    await until(() => {
      expect(toastText()).toContain(w().web.shared.ui.toast.orderChanged);
    });
    click(need(document.body, '.c-toast__undo'));

    // back where it stood: after «Робота», the one it followed
    await until(() => {
      expect(studio.workspaceCalls.ordered.at(-1)).toEqual({ id: home.id, after: work.id });
    });
    expect(studio.workspaces.map((one) => one.name)).toEqual([
      w().web.shared.lib.seedNames.mainWorkspace,
      'Work',
      'Home',
    ]);
  });

  it('asks for no place when there is one workspace only: its own menu has the rename and no delete', async () => {
    const { root } = await openProjects(fakeProjectsStudio());

    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows()).toContain(w().web.shared.lib.seedNames.mainWorkspace);
    });
    rightClick(menuRow(w().web.shared.lib.seedNames.mainWorkspace));

    await until(() => {
      expect(rowMenuValues()).toEqual(['rename']);
    });
  });
});

describe('a workspace’s own menu in the dropdown', () => {
  it('opens over the dropdown, which stays open, and «Перейменувати» opens that workspace’s popover with its name selected', async () => {
    const { root, home } = await threeWorkspaces();
    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows()).toContain('Home');
    });

    rightClick(menuRow('Home'));
    await until(() => {
      expect(rowMenuValues()).toEqual(['to-start', 'rename', 'remove']);
    });
    expect(menuRows()).toContain(w().web.entities.workspace.menu.newWorkspace);
    click(need(document.body, '[data-menu-value="rename"]'));

    const field = await until(
      () => need(document.body, '[data-testid="workspace-look"] input') as HTMLInputElement,
    );
    await until(() => {
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe(home.name);
      expect(field.selectionStart).toBe(0);
      expect(field.selectionEnd).toBe(field.value.length);
    });
    expect(document.querySelector('[data-menu-value="rename"]')).toBeNull();
    expect(document.querySelector('[data-menu-value="new"]')).toBeNull();
  });

  it('«Видалити простір» opens that workspace’s delete wizard', async () => {
    const { root } = await threeWorkspaces();
    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows()).toContain('Home');
    });

    rightClick(menuRow('Home'));
    await until(() => {
      expect(rowMenuValues()).toContain('remove');
    });
    click(need(document.body, '[data-menu-value="remove"]'));

    await until(() => need(document.body, '[role="alertdialog"]'));
    expect(document.querySelector('[data-menu-value="new"]')).toBeNull();
  });
});
