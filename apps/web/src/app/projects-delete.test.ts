import { MAX_FRAMES_PER_CALL } from '@onart/contracts';
import { describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useActStore } from '../shared/lib/index.ts';
import { toasts } from '../shared/ui/index.ts';
import { click, need } from './gallery-harness.ts';
import {
  menuRow,
  menuRows,
  openProjects,
  rightClick,
  rowOf,
  toastText,
  useProjectsHarness,
} from './projects-harness.ts';
import { fakeWorkspace } from '../testing/fake-workspaces.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';

useProjectsHarness();

const NBSP = String.fromCodePoint(0xa0);

const open = (path?: (bannerId: string) => string) => openProjects(fakeProjectsStudio(), path);

const dialog = (): HTMLElement | null => document.querySelector('[role="alertdialog"]');

/** Opens the menu of project `id` on its «У кошик» row. */
async function openMenu(root: ParentNode, id: string): Promise<void> {
  rightClick(rowOf(root, id));
  await until(() => {
    expect(menuRows()).toContain(w().web.features.frameActions.rows.trash);
  });
}

/** Presses «Видалити назавжди» of the menu of project `id` with Shift held (the row changes its words) and waits for the question. */
async function askDelete(root: ParentNode, id: string): Promise<HTMLElement> {
  await openMenu(root, id);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true }));
  await until(() => {
    expect(menuRows()).toContain(w().web.features.frameActions.rows.purge);
  });
  menuRow(w().web.features.frameActions.rows.purge).dispatchEvent(
    new MouseEvent('click', { bubbles: true, shiftKey: true }),
  );
  await until(() => {
    expect(dialog()).not.toBeNull();
  });
  return need(document.body, '[role="alertdialog"]');
}

/** A key on the row of project `id`, which the keyboard (Tab) just focused. */
const pressOnRow = (root: ParentNode, id: string, init: KeyboardEventInit): void => {
  const row = rowOf(root, id);
  row.focus();
  row.dispatchEvent(new KeyboardEvent('keyup', { code: 'Tab', key: 'Tab', bubbles: true }));
  row.dispatchEvent(
    new KeyboardEvent('keydown', {
      code: 'Delete',
      key: 'Delete',
      bubbles: true,
      cancelable: true,
      ...init,
    }),
  );
};

describe('deleting a project', () => {
  it('counts the project’s live frames in the question, never the ones in the trash', async () => {
    const { root, studio, banner } = await open();
    studio.held.projects[banner.id] = { refs: 2, texts: 3 };

    const question = await askDelete(root, banner.id);

    // «Банер» holds two frames and one in the trash; the references and texts are what the studio counts
    expect(question.textContent).toContain(
      w().web.widgets.cProjectsPanel.deleteCollection.withCounts(
        'Banner',
        [
          `2${NBSP}${w().web.shared.lib.plural.frame(2)}`,
          `2${NBSP}${w().web.shared.lib.plural.reference(2)}`,
          `3${NBSP}${w().web.shared.lib.plural.savedText(3)}`,
        ].join(', '),
      ),
    );
  });

  it('does nothing on Esc', async () => {
    const { root, studio, banner } = await open();
    const question = await askDelete(root, banner.id);

    question.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    );

    await until(() => {
      expect(dialog()).toBeNull();
    });
    expect(studio.deleted).toEqual([]);
  });

  it('lands the page on the first other project, and deletes', async () => {
    const { root, studio, router, banner } = await open();
    const question = await askDelete(root, banner.id);

    click(need(question, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(studio.deleted).toEqual([{ id: banner.id, purge: true }]);
    });
    await until(() => {
      expect(router.currentRoute.value.params.projectId).toBe(studio.projects[0]?.id);
    });
  });

  it('keeps the workspace: the page lands on the first other project of the same workspace, never on one of another', async () => {
    const world = fakeProjectsStudio();
    const work = fakeWorkspace('Робота', 1);
    world.studio.workspaces.push(work);
    // «Sandbox» stays in «Основний» and comes first in the studio's list; «Банер» and «Постер» are in «Робота», the one on screen
    world.studio.projects = world.studio.projects.map((project) =>
      project.id === world.sandbox.id ? project : { ...project, workspaceId: work.id },
    );
    const { root, studio, router, banner, poster } = await openProjects(world, undefined, [
      'Banner',
      'Poster',
    ]);
    const seen: unknown[] = [];
    router.afterEach((to) => {
      seen.push(to.params.projectId);
    });
    const question = await askDelete(root, banner.id);

    click(need(question, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(studio.deleted).toEqual([{ id: banner.id, purge: true }]);
    });
    await until(() => {
      expect(router.currentRoute.value.params.projectId).toBe(poster.id);
    });
    // it went straight there: a step through «Sandbox» of the other workspace is the fault
    expect([...new Set(seen)]).toEqual([poster.id]);
  });
});

describe('deleting a project whose frames lie on a drive that is not there', () => {
  it('says so, keeps the project, and «Видалити лише записи» ends the rows and deletes the project', async () => {
    const { root, studio, gallery, poster } = await open();
    const frame = gallery.frames.find((one) => one.projectId === poster.id);
    studio.refuseNext.delete = {
      code: 'CONFLICT',
      reason: 'unreachable',
      details: { ids: [frame?.id ?? ''] },
    };
    const question = await askDelete(root, poster.id);

    click(need(question, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(toastText()).toContain(w().web.shared.lib.conflictLines.unreachable);
    });
    expect(studio.projects).toHaveLength(3);
    toasts.at(-1)?.action?.run();
    await until(() => {
      expect(studio.deleted).toEqual([
        { id: poster.id, purge: true },
        { id: poster.id, purge: true },
      ]);
    });
    expect(gallery.calls.purge).toEqual([{ ids: [frame?.id], forget: true }]);
    expect(studio.projects).toHaveLength(2);
  });
});

describe('deleting a project whose frames wait for a move to be put back', () => {
  it('says so in its own words, keeps the project and offers no «Видалити лише записи»', async () => {
    const { root, studio, poster } = await open();
    studio.refuseNext.delete = { code: 'CONFLICT', reason: 'unsettled', details: { ids: [] } };
    const question = await askDelete(root, poster.id);

    click(need(question, '[data-testid="confirm-action"]'));

    await until(() => {
      expect(toastText()).toContain(w().web.shared.lib.conflictLines.unsettled);
    });
    expect(toastText()).not.toContain(w().web.shared.lib.conflictLines.forgetOnly);
    expect(studio.projects).toHaveLength(3);
  });
});

describe('sending a project to the trash', () => {
  it('goes at once, with no question: the menu’s «У кошик» deletes without purge and the page lands on the first other project', async () => {
    const { root, studio, router, banner, gallery } = await open();
    // the fake names the frames it took to the trash from its own list
    studio.frames = gallery.frames
      .filter((frame) => frame.projectId === banner.id && frame.status === 'active')
      .map((frame) => ({ id: frame.id, projectId: frame.projectId }));

    await openMenu(root, banner.id);
    click(menuRow(w().web.features.frameActions.rows.trash));

    await until(() => {
      expect(studio.deleted).toEqual([{ id: banner.id }]);
    });
    await until(() => {
      expect(router.currentRoute.value.params.projectId).toBe(studio.projects[0]?.id);
    });
    expect(dialog()).toBeNull();
    expect(toastText()).toContain(
      w().web.widgets.cProjectsPanel.deleteCollection.inTrash('Banner'),
    );
    expect(toastText()).toContain(w().common.undo);
  });

  it('is undone by the toast: the project comes back, then the frames it took are restored', async () => {
    const { root, studio, banner, gallery } = await open();
    const restore = vi.fn().mockResolvedValue({ items: [] });
    (studio.client.frames as unknown as { restore: unknown }).restore = restore;
    // the fake names the frames it took to the trash from its own list
    studio.frames = gallery.frames
      .filter((frame) => frame.projectId === banner.id && frame.status === 'active')
      .map((frame) => ({ id: frame.id, projectId: frame.projectId }));
    await openMenu(root, banner.id);
    click(menuRow(w().web.features.frameActions.rows.trash));
    await until(() => {
      expect(toasts).toHaveLength(1);
    });

    await toasts[0]?.undo?.();

    expect(studio.undeleted).toEqual([{ id: banner.id }]);
    expect(studio.projects.map((one) => one.id)).toContain(banner.id);
    expect(restore).toHaveBeenCalledWith({
      ids: [gallery.at(0).id, gallery.at(1).id],
    });
    // the row is also a row of the history: redo deletes it again
    await toasts[0]?.redo?.();
    expect(studio.deleted).toEqual([{ id: banner.id }, { id: banner.id }]);
  });

  it('says what the project came back as when its name was taken since, and does not refuse', async () => {
    const { root, studio, banner } = await open();
    await openMenu(root, banner.id);
    click(menuRow(w().web.features.frameActions.rows.trash));
    await until(() => {
      expect(toasts).toHaveLength(1);
    });
    studio.projects = [...studio.projects, { ...banner, id: 'prj_zzzzzzzzzz', slug: 'again' }];

    await toasts[0]?.undo?.();

    expect(studio.projects.map((one) => one.name)).toContain('Banner 2');
    expect(toastText()).toContain(w().web.entities.project.acts.revived('Banner 2', 'Banner'));
  });

  it('undoes a project of more frames than one call takes, a call at a time', async () => {
    const { root, studio, banner } = await open();
    const restore = vi.fn().mockResolvedValue({ items: [] });
    (studio.client.frames as unknown as { restore: unknown }).restore = restore;
    studio.frames = Array.from({ length: MAX_FRAMES_PER_CALL + 1 }, (_, n) => ({
      id: `frm_${String(n).padStart(10, '0')}`,
      projectId: banner.id,
    }));
    await openMenu(root, banner.id);
    click(menuRow(w().web.features.frameActions.rows.trash));
    await until(() => {
      expect(toasts).toHaveLength(1);
    });

    await toasts[0]?.undo?.();

    const sizes = restore.mock.calls.map(([input]) => (input as { ids: string[] }).ids.length);
    expect(sizes).toEqual([MAX_FRAMES_PER_CALL, 1]);
  });

  it('finishes the frames on a second undo after a chunk failed, and asks for the project only once', async () => {
    const { root, studio, banner } = await open();
    const restore = vi
      .fn()
      .mockResolvedValueOnce({ items: [] })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ items: [] });
    (studio.client.frames as unknown as { restore: unknown }).restore = restore;
    studio.frames = Array.from({ length: MAX_FRAMES_PER_CALL * 2 + 1 }, (_, n) => ({
      id: `frm_${String(n).padStart(10, '0')}`,
      projectId: banner.id,
    }));
    await openMenu(root, banner.id);
    click(menuRow(w().web.features.frameActions.rows.trash));
    await until(() => {
      expect(toasts).toHaveLength(1);
    });

    await expect(toasts[0]?.undo?.()).rejects.toThrow();
    await toasts[0]?.undo?.();

    expect(studio.undeleted).toEqual([{ id: banner.id }]);
    const sizes = restore.mock.calls.map(([input]) => (input as { ids: string[] }).ids.length);
    expect(sizes).toEqual([MAX_FRAMES_PER_CALL, MAX_FRAMES_PER_CALL, MAX_FRAMES_PER_CALL, 1]);
  });

  it('keeps the row’s frames after a redo, so a frame that went with the project kills it when purged', async () => {
    const { root, studio, banner } = await open();
    studio.frames = [{ id: 'frm_0000000001', projectId: banner.id }];
    await openMenu(root, banner.id);
    click(menuRow(w().web.features.frameActions.rows.trash));
    await until(() => {
      expect(toasts).toHaveLength(1);
    });
    await toasts[0]?.undo?.();
    studio.frames = [
      { id: 'frm_0000000001', projectId: banner.id },
      { id: 'frm_0000000002', projectId: banner.id },
    ];

    await toasts[0]?.redo?.();

    const row = useActStore().rows.at(-1);
    expect(row?.frames).toEqual(['frm_0000000001', 'frm_0000000002']);
  });

  it('says «Колекція ще генерує» when the studio refuses a busy project, and no toast offers an undo', async () => {
    const { root, studio, poster } = await open();
    studio.refuseNext.delete = { code: 'CONFLICT', reason: 'busy' };

    await openMenu(root, poster.id);
    click(menuRow(w().web.features.frameActions.rows.trash));

    await until(() => {
      expect(toastText()).toContain(w().web.shared.lib.conflictLines.busy);
    });
    expect(toastText()).not.toContain(w().common.undo);
  });

  it('takes Del on a focused row for the trash and Shift+Del for the question', async () => {
    const { root, studio, banner, poster } = await open();

    pressOnRow(root, poster.id, {});
    await until(() => {
      expect(studio.deleted).toEqual([{ id: poster.id }]);
    });
    expect(dialog()).toBeNull();

    pressOnRow(root, banner.id, { shiftKey: true });
    await until(() => {
      expect(dialog()).not.toBeNull();
    });
    expect(studio.deleted).toHaveLength(1);
    expect(need(document.body, '[role="alertdialog"]').textContent).toContain(
      // the question's head, whatever counts follow it
      w().web.widgets.cProjectsPanel.deleteCollection.empty('Banner').slice(0, -1),
    );
  });

  it('leaves Del to the gallery on a row the keyboard did not focus (a press or a closed menu returned the focus)', async () => {
    const { root, studio, poster } = await open();
    const row = rowOf(root, poster.id);
    const del = (): KeyboardEvent =>
      new KeyboardEvent('keydown', {
        code: 'Delete',
        key: 'Delete',
        bubbles: true,
        cancelable: true,
      });

    row.focus();
    const pressed = del();
    row.dispatchEvent(pressed);
    // Tab brought the focus, then it left: a script returning it later is not the keyboard
    row.dispatchEvent(new KeyboardEvent('keyup', { code: 'Tab', key: 'Tab', bubbles: true }));
    row.blur();
    row.focus();
    const returned = del();
    row.dispatchEvent(returned);

    expect(pressed.defaultPrevented).toBe(false);
    expect(returned.defaultPrevented).toBe(false);
    expect(studio.deleted).toEqual([]);
  });
});

describe('live events', () => {
  it('removes a row on project.deleted and lands the open page on the first project', async () => {
    const { studio, router, banner } = await open();

    studio.projects = studio.projects.filter((one) => one.id !== banner.id);
    studio.emit({
      id: 2,
      type: 'project.deleted',
      at: '2026-10-18T10:00:00.000Z',
      data: { id: banner.id, frames: 3, assets: 0 },
    });

    await until(() => {
      expect(router.currentRoute.value.params.projectId).toBe(studio.projects[0]?.id);
    });
  });

  it('closes a preview of the vanished project’s frame on landing', async () => {
    const { studio, router, gallery, banner } = await open();
    await router.push({
      name: 'project',
      params: { projectId: banner.id },
      query: { frame: gallery.at(0).id },
    });

    studio.projects = studio.projects.filter((one) => one.id !== banner.id);
    studio.emit({
      id: 3,
      type: 'project.deleted',
      at: '2026-10-18T10:00:00.000Z',
      data: { id: banner.id, frames: 3, assets: 0 },
    });

    await until(() => {
      expect(router.currentRoute.value.query.frame).toBeUndefined();
    });
  });
});
