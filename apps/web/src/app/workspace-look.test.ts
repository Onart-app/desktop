import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeWorkspace } from '../testing/fake-workspaces.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click, need } from './gallery-harness.ts';
import {
  key,
  menuRow,
  menuRows,
  openProjects,
  toastText,
  typeInto,
  useProjectsHarness,
} from './projects-harness.ts';

useProjectsHarness();

// The workspace's settings popover: the head's mark opens it (open or folded), the name opens the menu; a pick applies at once,
// the name is renamed in place, and «Видалити простір» is the last row (it opens the delete dialog, `workspace-delete.test.ts`).

const swatch = (word: string): HTMLElement => need(document.body, `[aria-label="${word}"]`);

describe('the workspace look popover', () => {
  it('opens from the head’s mark, and applies a colour and then an icon at once, the arrows leading from the colours through the search into the grid', async () => {
    const { root, studio } = await openProjects(fakeProjectsStudio());

    click(need(root, '[data-testid="workspace-head-mark"]'));

    await until(() => {
      expect(document.querySelector('[data-testid="workspace-look"]')).not.toBeNull();
    });
    click(swatch(w().web.entities.workspace.look.colors.blue));
    await until(() => {
      expect(studio.workspaceCalls.looked).toEqual([{ id: MAIN_WORKSPACE_ID, color: 'blue' }]);
    });
    // the pick shows before the studio's answer is read back, and stays after it
    await until(() => {
      expect(swatch(w().web.entities.workspace.look.colors.blue).getAttribute('aria-checked')).toBe(
        'true',
      );
    });

    swatch(w().web.entities.workspace.look.colors.blue).focus();
    key(document.activeElement ?? document.body, 'ArrowDown');
    expect(
      (document.activeElement as HTMLElement).closest<HTMLElement>('[data-look-zone]')?.dataset
        .lookZone,
    ).toBe('search');
    key(document.activeElement ?? document.body, 'ArrowDown');
    expect((document.activeElement as HTMLElement).dataset.lookZone).toBe('icons');
    click(swatch(w().web.entities.workspace.look.icons.gem));
    await until(() => {
      expect(studio.workspaceCalls.looked.at(-1)).toEqual({ id: MAIN_WORKSPACE_ID, icon: 'gem' });
    });
    await until(() => {
      expect(swatch(w().web.entities.workspace.look.icons.gem).getAttribute('aria-checked')).toBe(
        'true',
      );
    });
  });

  it('finds a Material icon by its name and its tags after the project’s own, and stores the pick as material:<name>', async () => {
    const world = fakeProjectsStudio();
    world.studio.materialIcons = [
      { name: 'airplane_ticket', tags: ['flight', 'travel'], categories: [] },
      { name: 'flight', tags: ['plane'], categories: ['Transit'] },
      { name: 'anchor', tags: ['ship'], categories: [] },
    ];
    const { root, studio } = await openProjects(world);

    click(need(root, '[data-testid="workspace-head-mark"]'));
    const search = await until(
      () => need(document.body, '[data-testid="workspace-icon-search"] input') as HTMLInputElement,
    );
    typeInto(search, 'flight');
    await until(() => {
      const cells = [...document.querySelectorAll('[data-look-zone="icons"]')];
      expect(cells.map((cell) => cell.getAttribute('aria-label'))).toEqual([
        'flight',
        'airplane ticket',
      ]);
    });
    click(need(document.body, '[data-look-zone="icons"][aria-label="flight"]'));
    await until(() => {
      expect(studio.workspaceCalls.looked.at(-1)).toEqual({
        id: MAIN_WORKSPACE_ID,
        icon: 'material:flight',
      });
    });
  });

  it('says Material is internet-only when the studio is offline with no list kept, and still finds the project’s own icons', async () => {
    const world = fakeProjectsStudio();
    world.studio.materialIcons = 'offline';
    await openProjects(world);

    click(need(document.body, '[data-testid="workspace-head-mark"]'));
    const search = await until(
      () => need(document.body, '[data-testid="workspace-icon-search"] input') as HTMLInputElement,
    );
    // the line ends the list: the project's own matches come first
    typeInto(search, 'тека');
    await until(() => {
      expect(document.querySelector('[data-testid="workspace-icons-offline"]')).not.toBeNull();
    });
    expect(document.querySelectorAll('[data-look-zone="icons"]').length).toBeGreaterThan(0);
  });

  it('renames in place by Enter or by leaving the field, refusing a taken name with the words of «Перейменувати», and Esc restores', async () => {
    const world = fakeProjectsStudio();
    world.studio.workspaces.push(fakeWorkspace('Work', 1));
    const { root, studio } = await openProjects(world);

    click(need(root, '[data-testid="workspace-head-mark"]'));
    const field = await until(
      () => need(document.body, '[data-testid="workspace-look"] input') as HTMLInputElement,
    );

    // a name another workspace has is said in the field and never sent
    typeInto(field, 'work');
    key(field, 'Enter');
    await until(() => {
      expect(field.getAttribute('aria-invalid')).toBe('true');
    });
    expect(studio.workspaceCalls.renamed).toHaveLength(0);

    // a refusal of a name the list did not know is still a toast
    studio.refuseNext.workspace = { code: 'CONFLICT', reason: 'name-taken' };
    typeInto(field, 'Fresh');
    key(field, 'Enter');
    await until(() => {
      expect(toastText()).toContain(w().common.nameTaken);
    });

    typeInto(field, 'Dropped');
    key(field, 'Escape');
    expect(field.value).toBe(w().web.shared.lib.seedNames.mainWorkspace);
    expect(studio.workspaceCalls.renamed).toHaveLength(1);

    typeInto(field, 'Home');
    field.blur();
    await until(() => {
      expect(studio.workspaceCalls.renamed.at(-1)).toEqual({ id: MAIN_WORKSPACE_ID, name: 'Home' });
    });
  });

  it('keeps the focus inside after Esc restores the name, so a second Esc closes the popover', async () => {
    const { root } = await openProjects(fakeProjectsStudio());

    click(need(root, '[data-testid="workspace-head-mark"]'));
    const field = await until(
      () => need(document.body, '[data-testid="workspace-look"] input') as HTMLInputElement,
    );
    field.focus();
    typeInto(field, 'Dropped');
    key(field, 'Escape');
    expect(field.value).toBe(w().web.shared.lib.seedNames.mainWorkspace);
    await until(() => {
      expect(document.activeElement?.closest('[data-testid="workspace-look"]')).not.toBeNull();
    });

    key(document.activeElement ?? document.body, 'Escape');
    await until(() => {
      expect(document.querySelector('[data-testid="workspace-look"]')).toBeNull();
    });
  });
});

describe('the workspace head’s two targets', () => {
  it('draws no «Видалити простір» for the only workspace', async () => {
    const only = await openProjects(fakeProjectsStudio());
    click(need(only.root, '[data-testid="workspace-head-mark"]'));
    await until(() => {
      expect(document.querySelector('[data-testid="workspace-look"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-testid="workspace-remove"]')).toBeNull();
    key(document.activeElement ?? document.body, 'Escape');
    await until(() => {
      expect(document.querySelector('[data-testid="workspace-look"]')).toBeNull();
    });
  });
});

describe('a workspace row’s settings button', () => {
  const openOther = async () => {
    const world = fakeProjectsStudio();
    const other = fakeWorkspace('Work', 1);
    world.studio.workspaces.push(other);
    const opened = await openProjects(world);
    click(need(opened.root, '[data-testid="workspace-head"]'));
    const button = await until(() =>
      need(document.body, `[data-menu-trail="settings:${other.id}"]`),
    );
    return { ...opened, other, button };
  };

  it('opens that workspace’s popover without switching, and its writes go to that workspace’s id', async () => {
    const { root, studio, other, button } = await openOther();
    expect(button.getAttribute('aria-label')).toBe(w().web.entities.workspace.menu.settings);

    click(button);
    const field = await until(
      () => need(document.body, '[data-testid="workspace-look"] input') as HTMLInputElement,
    );
    // the popover is the other workspace's; the head still shows the one on screen
    expect(field.value).toBe('Work');
    expect(need(root, '[data-testid="workspace-head"]').textContent).toContain(
      w().web.shared.lib.seedNames.mainWorkspace,
    );
    expect(menuRows()).toEqual([]);

    click(swatch(w().web.entities.workspace.look.colors.blue));
    await until(() => {
      expect(studio.workspaceCalls.looked).toEqual([{ id: other.id, color: 'blue' }]);
    });
    typeInto(field, 'Home');
    field.blur();
    await until(() => {
      expect(studio.workspaceCalls.renamed.at(-1)).toEqual({ id: other.id, name: 'Home' });
    });
    // two workspaces: its delete row is there (the PC), and the head still shows the one on screen
    expect(document.querySelector('[data-testid="workspace-remove"]')).not.toBeNull();
    expect(need(root, '[data-testid="workspace-head"]').textContent).toContain(
      w().web.shared.lib.seedNames.mainWorkspace,
    );
  });

  it('closes the popover when the head’s menu opens over it', async () => {
    const { root, button } = await openOther();
    click(button);
    await until(() => need(document.body, '[data-testid="workspace-look"]'));

    click(need(root, '[data-testid="workspace-head"]'));
    await until(() => {
      expect(menuRows().length).toBeGreaterThan(0);
    });
    expect(document.querySelector('[data-testid="workspace-look"]')).toBeNull();
  });

  it('keeps the row’s own press switching', async () => {
    const { root } = await openOther();

    click(menuRow('Work'));
    await until(() => {
      expect(need(root, '[data-testid="workspace-head"]').textContent).toContain('Work');
    });
    expect(document.querySelector('[data-testid="workspace-look"]')).toBeNull();
  });
});
