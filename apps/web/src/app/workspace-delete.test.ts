import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeWorkspace } from '../testing/fake-workspaces.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
import { click, need } from './gallery-harness.ts';
import { openProjects, useProjectsHarness } from './projects-harness.ts';

useProjectsHarness();

// The delete dialog of a workspace: «Видалити простір» opens it on «Видалити назавжди»; every choice sends its own
// fate; a delete that stopped midway is finished by the second press with the same project; a missing folder leaves a purge and moving
// the projects. The sentence is `delete-view.test.ts`'s.

const BAN_ID = 'prj_0000000099';

/** The world with a second workspace, «Робота», and the dialog open on «Основний» (the one on screen); `trash` puts a trashed frame in «Банер». */
async function openDialog(trash = false) {
  const world = fakeProjectsStudio();
  const banner = world.studio.projects.find((project) => project.slug === 'banner');
  if (banner !== undefined) {
    // a workspace that holds a frame asks its fate; one that holds nothing only asks
    world.studio.frames.push({ projectId: banner.id });
    if (trash) {
      world.studio.frames.push({ projectId: banner.id, status: 'trashed' });
    }
  }
  const work = fakeWorkspace('Work', 1);
  world.studio.workspaces.push(work);
  const opened = await openProjects(world);
  await askDelete(opened.root);
  return { ...opened, work };
}

/** The settings popover's «Видалити простір», until the dialog stands. */
async function askDelete(root: HTMLElement): Promise<void> {
  click(need(root, '[data-testid="workspace-head-mark"]'));
  click(await until(() => need(document.body, '[data-testid="workspace-remove"]')));
  await until(() => need(document.body, '[role="alertdialog"]'));
}

const dialog = (): HTMLElement => need(document.body, '[role="alertdialog"]');

/** The button of the dialog with this text. */
function button(label: string): HTMLElement {
  const found = [...dialog().querySelectorAll<HTMLElement>('button')].find(
    (one) => one.textContent.trim() === label,
  );
  if (found === undefined) {
    throw new Error(`no button «${label}»`);
  }
  return found;
}

/** The button of the dialog with this text, once the dialog has drawn it. */
const pick = (label: string): Promise<HTMLElement> => until(() => button(label));

const confirm = (): void => {
  click(need(document.body, '[data-testid="confirm-action"]'));
};

/** The dialog is ready to act: the content is read, so the sentence is there. */
const sentenceReady = (): Promise<HTMLElement> =>
  until(() => {
    const sentence = need(document.body, '[data-testid="workspace-delete-sentence"]');
    expect(sentence.textContent.trim()).not.toBe('');
    return sentence;
  });

describe('the workspace delete dialog', () => {
  it('opens on «Видалити назавжди» and a purge sends the purge fate, then shows the first remaining workspace', async () => {
    const { root, studio } = await openDialog();
    await sentenceReady();

    confirm();

    await until(() => {
      expect(studio.workspaceCalls.deleted).toEqual([
        { id: MAIN_WORKSPACE_ID, fate: { kind: 'purge' } },
      ]);
    });
    await until(() => {
      expect(need(root, '[data-testid="workspace-head"]').textContent).toContain('Work');
    });
    await until(() => {
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    });
  });

  it('with nothing inside it only asks: the sentence and «Видалити», which sends the purge', async () => {
    const world = fakeProjectsStudio();
    world.studio.workspaces.push(fakeWorkspace('Work', 1));
    const { root, studio } = await openProjects(world);
    studio.projects.splice(0);
    await askDelete(root);
    await sentenceReady();
    const action = await pick(w().common.delete);
    expect(
      [...dialog().querySelectorAll('button')].map((one) => one.textContent.trim()),
    ).not.toContain(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace);

    click(action);

    await until(() => {
      expect(studio.workspaceCalls.deleted).toEqual([
        { id: MAIN_WORKSPACE_ID, fate: { kind: 'purge' } },
      ]);
    });
  });

  it('moving keeps the projects and the trash by default, into the first other workspace', async () => {
    const { studio, work } = await openDialog();
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace));
    await sentenceReady();

    click(need(document.body, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(studio.workspaceCalls.deleted).toEqual([
        {
          id: MAIN_WORKSPACE_ID,
          fate: { kind: 'move', into: work.id, keep: 'projects', trash: true },
        },
      ]);
    });
  });

  it('asks to move the trash only when the trash holds frames', async () => {
    await openDialog();
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace));
    await sentenceReady();
    expect(dialog().querySelector('[role="switch"]')).toBeNull();
    expect(dialog().textContent).not.toContain(
      w().web.widgets.cProjectsPanel.deleteWorkspace.moveTrash,
    );
  });

  it('moving into one project with the trash switched off sends both choices', async () => {
    const { studio, work } = await openDialog(true);
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace));
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.intoOne));
    click(need(dialog(), '[role="switch"]'));
    await sentenceReady();

    confirm();

    await until(() => {
      expect(studio.workspaceCalls.deleted).toEqual([
        {
          id: MAIN_WORKSPACE_ID,
          fate: { kind: 'move', into: work.id, keep: 'one', trash: false },
        },
      ]);
    });
  });

  it('keeps the dialog open when the delete stops midway, and the second press names the project the first made', async () => {
    const { studio, work } = await openDialog();
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace));
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.intoOne));
    await sentenceReady();
    studio.refuseNext.workspace = { code: 'CONFLICT', details: { project: BAN_ID } };

    confirm();
    await until(() => {
      expect(studio.workspaceCalls.deleted).toHaveLength(1);
      expect(need(dialog(), '[role="alert"]').textContent.trim()).not.toBe('');
    });
    confirm();

    await until(() => {
      expect(studio.workspaceCalls.deleted).toEqual([
        {
          id: MAIN_WORKSPACE_ID,
          fate: { kind: 'move', into: work.id, keep: 'one', trash: true },
        },
        {
          id: MAIN_WORKSPACE_ID,
          fate: { kind: 'move', into: work.id, keep: 'one', trash: true, project: BAN_ID },
        },
      ]);
    });
  });

  it('still fills the project a stopped delete made when the dialog is closed and opened again', async () => {
    const { root, studio, work } = await openDialog();
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace));
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.intoOne));
    await sentenceReady();
    studio.refuseNext.workspace = { code: 'CONFLICT', details: { project: BAN_ID } };
    confirm();
    await until(() => {
      expect(need(dialog(), '[role="alert"]').textContent.trim()).not.toBe('');
    });

    click(button(w().common.cancel));
    await until(() => {
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    });
    await askDelete(root);
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace));
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.intoOne));
    await sentenceReady();
    confirm();

    await until(() => {
      expect(studio.workspaceCalls.deleted.at(-1)).toEqual({
        id: MAIN_WORKSPACE_ID,
        fate: { kind: 'move', into: work.id, keep: 'one', trash: true, project: BAN_ID },
      });
    });
  });

  it('takes «В одну колекцію» away when a folder is missing, and leaves a purge and moving the projects', async () => {
    const { studio, work } = await openDialog();
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace));
    click(await pick(w().web.widgets.cProjectsPanel.deleteWorkspace.intoOne));
    await sentenceReady();
    studio.refuseNext.workspace = {
      code: 'CONFLICT',
      reason: 'root-missing',
      details: { projects: ['banner'] },
    };

    confirm();

    await until(() => {
      expect(dialog().textContent).toContain('banner');
    });
    expect([...dialog().querySelectorAll('button')].map((one) => one.textContent.trim())).toEqual(
      expect.not.arrayContaining([w().web.widgets.cProjectsPanel.deleteWorkspace.intoOne]),
    );
    // the move names the change; a one-item well is no choice, so «Зберегти колекції» is not drawn either
    expect(dialog().textContent).toContain(
      w().web.entities.workspace.delete.gatherImpossible(['banner']),
    );
    expect(button(w().web.entities.workspace.delete.purge)).toBeDefined();
    expect([...dialog().querySelectorAll('button')].map((one) => one.textContent.trim())).toEqual(
      expect.not.arrayContaining([w().web.widgets.cProjectsPanel.deleteWorkspace.keepCollections]),
    );

    // a purge is not refused for the folder: the note is the move's and goes with the mode, and comes back with the move
    click(button(w().web.entities.workspace.delete.purge));
    await until(() => {
      expect(dialog().querySelector('[role="alert"]')).toBeNull();
    });
    click(button(w().web.widgets.cProjectsPanel.deleteWorkspace.moveToWorkspace));
    await until(() => {
      expect(dialog().textContent).toContain(
        w().web.entities.workspace.delete.gatherImpossible(['banner']),
      );
    });

    confirm();
    await until(() => {
      expect(studio.workspaceCalls.deleted.at(-1)).toEqual({
        id: MAIN_WORKSPACE_ID,
        fate: { kind: 'move', into: work.id, keep: 'projects', trash: true },
      });
    });
  });
});
