import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { clearToasts, DISCARD_GRACE_MS, TOAST_TTL_MS, toasts } from '../shared/ui/index.ts';
import { useActStore } from '../shared/lib/index.ts';
import { setPage } from '../testing/dom-fixture.ts';
import { fakeFrame } from '../testing/fake-gallery.ts';
import { fakeProject } from '../testing/fake-studio.ts';
import { fakeWorkspace } from '../testing/fake-workspaces.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';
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

/**
 * The anonymous session's frames: no votes, no «Обране», no trash; Del takes the frame off at once with
 * «Скасувати» and deletes its file when its grace (longer than the toast) runs out; «Зберегти в колекцію…» asks for the workspace, then its project.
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  setPage();
});

const WORK = 'Work';
const WORK_PROJECT = 'Studio';
const EMPTY = 'Empty';
const texts = () => w().web.features.frameActions;

/** The studio with a live session of two frames, a second workspace «Work» holding a project, opened on the session. */
async function openSession(
  prepare?: (studio: ReturnType<typeof fakeProjectsStudio>['studio']) => void,
) {
  const world = fakeProjectsStudio();
  const work = fakeWorkspace(WORK, 1);
  const workProject = { ...fakeProject('studio-x', WORK_PROJECT), workspaceId: work.id };
  world.studio.workspaces.push(work);
  world.studio.projects.push(workProject);
  prepare?.(world.studio);
  const session = await world.studio.client.anonymous.start();
  world.gallery.frames = [
    fakeFrame({ projectId: session.projectId }),
    fakeFrame({ projectId: session.projectId }),
  ];
  const one = await mountGallery(world.studio, `/p/${session.projectId}`);
  mounted.push(one);
  await until(() => {
    expect(tilesOf(one.root)).toHaveLength(2);
  });
  return { ...world, ...one, workProject, work };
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
const cell = (label: string): HTMLElement => {
  const found = [
    ...document.querySelectorAll<HTMLElement>('[role="alertdialog"] .c-cell-select'),
  ].find((item) => item.querySelector('.c-cell-select__label')?.textContent.trim() === label);
  if (found === undefined) {
    throw new Error(`no cell ${label}`);
  }
  return found;
};

describe('Del in the session', () => {
  it('takes the frame off at once, «Скасувати» puts it back, and the file goes for good only after the grace, past the toast — no trash', async () => {
    const { root, gallery } = await openSession();
    const first = gallery.at(0);
    const tile = tileOf(root, first);
    // no vote, no star on a session tile
    tile.dispatchEvent(new MouseEvent('mouseenter'));
    expect(tile.querySelector(`[aria-label="${texts().rows.like}"]`)).toBeNull();
    expect(tile.querySelector(`[aria-label="${texts().rows.favoriteOn}"]`)).toBeNull();

    click(tile);
    press('Delete');
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    expect(document.body.textContent).toContain(
      texts().deleted(w().web.shared.lib.plural.framesWord(1)),
    );
    expect(gallery.calls.purge).toEqual([]);

    // «Скасувати»: the frame is back, nothing was deleted
    click(need(document.body, '.c-toast__undo'));
    await until(() => {
      expect(tilesOf(root)).toHaveLength(2);
    });
    expect(gallery.calls.purge).toEqual([]);

    // Del again: the toast goes after its 2 s, the frame stays deletable (the journal row still undoes it) until the grace runs out, and
    // then `frames.purge` deletes the file
    vi.useFakeTimers();
    click(tileOf(root, first));
    press('Delete');
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    await vi.advanceTimersByTimeAsync(TOAST_TTL_MS + 1000);
    expect(toasts).toHaveLength(0);
    expect(gallery.calls.purge).toEqual([]);
    expect(useActStore().rows.at(-1)?.state).toBe('done');
    await vi.advanceTimersByTimeAsync(DISCARD_GRACE_MS - TOAST_TTL_MS);
    await until(() => {
      expect(gallery.calls.purge).toEqual([{ ids: [first.id] }]);
    });
    expect(useActStore().rows.at(-1)?.state).toBe('dead');
    expect(gallery.calls.trash).toEqual([]);
  });
});

describe('a session that ends before the delete grace runs out', () => {
  it('purges nothing and says nothing: its end deleted the files', async () => {
    const { root, gallery, studio } = await openSession();
    vi.useFakeTimers();
    click(tileOf(root, gallery.at(0)));
    press('Delete');
    await until(() => {
      expect(tilesOf(root)).toHaveLength(1);
    });
    await studio.client.anonymous.end({ discard: true });
    await vi.advanceTimersByTimeAsync(DISCARD_GRACE_MS);
    expect(toasts.map((one) => one.text)).toEqual([]);
    expect(gallery.calls.purge).toEqual([]);
  });
});

describe('«Зберегти в колекцію…» in the session', () => {
  it('is in the right-click menu beside «Видалити», without the votes, and asks for the workspace, then its project', async () => {
    const { root, gallery, workProject } = await openSession();
    const frame = gallery.at(0);
    tileOf(root, frame).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    await until(() => {
      expect(rows()).toContain(texts().rows.keepInCollection);
    });
    expect(rows()).toContain(w().common.delete);
    const votesAndTrash = [
      texts().rows.like,
      texts().rows.dislike,
      texts().rows.favoriteOn,
      texts().rows.trash,
    ];
    for (const gone of votesAndTrash) {
      expect(rows()).not.toContain(gone);
    }

    click(row(texts().rows.keepInCollection));
    const dialog = await until(() => need(document.body, '[role="alertdialog"]'));
    expect(dialog.textContent).toContain(texts().placeQuestion(texts().verbKeep, 1));
    // the workspace first, its projects under it
    expect(cell(texts().workspaceLabel).textContent).toContain(
      w().web.shared.lib.seedNames.mainWorkspace,
    );
    expect(cell(texts().collectionLabel).textContent).toContain('Sandbox');

    click(cell(texts().workspaceLabel));
    await until(() => {
      expect(rows()).toEqual([w().web.shared.lib.seedNames.mainWorkspace, WORK]);
    });
    click(row(WORK));
    await until(() => {
      expect(cell(texts().collectionLabel).textContent).toContain(WORK_PROJECT);
    });

    const save = [...dialog.querySelectorAll('button')].find(
      (button) => button.textContent.trim() === texts().verbKeep,
    );
    click(save ?? dialog);
    await until(() => {
      expect(gallery.calls.move).toEqual([{ ids: [frame.id], projectId: workProject.id }]);
    });
    // the toast follows the answer, a few turns after the call is recorded
    await until(() => {
      expect(document.body.textContent).toContain(w().common.saved);
    });
  });
});

describe('«Зберегти в колекцію…» into a workspace with no project', () => {
  it('makes «Нова колекція» there under a name free in the whole studio, not only in that workspace', async () => {
    const empty = fakeWorkspace(EMPTY, 2);
    const fresh = w().web.entities.project.newCollection;
    const { root, gallery, studio } = await openSession((made) => {
      made.workspaces.push(empty);
      // another workspace already holds the name a new collection gets: names and slugs are unique studio-wide
      made.projects.push(fakeProject('nova-kolektsiia', fresh));
    });
    const frame = gallery.at(0);
    tileOf(root, frame).dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    await until(() => {
      expect(rows()).toContain(texts().rows.keepInCollection);
    });
    click(row(texts().rows.keepInCollection));
    const dialog = await until(() => need(document.body, '[role="alertdialog"]'));

    click(cell(texts().workspaceLabel));
    await until(() => {
      expect(rows()).toContain(EMPTY);
    });
    click(row(EMPTY));
    await until(() => {
      expect(cell(texts().collectionLabel).textContent).toContain(fresh);
    });
    const save = [...dialog.querySelectorAll('button')].find(
      (button) => button.textContent.trim() === texts().verbKeep,
    );
    click(save ?? dialog);

    await until(() => {
      expect(studio.added).toHaveLength(1);
    });
    expect(studio.added[0]).toMatchObject({ name: `${fresh} 2`, slug: 'nova-kolektsiia-2' });
    expect(studio.added[0]).toMatchObject({ workspaceId: empty.id });
  });
});
