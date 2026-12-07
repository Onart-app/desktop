import { describe, expect, it } from 'vitest';

import { projectCount } from '../entities/gallery-move/index.ts';
import { w } from '../shared/i18n/index.ts';
import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import {
  escape,
  field,
  notes,
  notesHave,
  openFolders,
  pressButton,
  text,
  toastUndo,
  toasts,
  typeAndLeave,
  useFoldersHarness,
} from './folders-harness.ts';
import { find, onPage } from './settings-harness.ts';

import type { FoldersStudio } from '../testing/folders-studio.ts';
import { until } from '../testing/until.ts';

useFoldersHarness();

/** A studio with three projects in the gallery `E:\out`. */
function threeProjects(): FoldersStudio {
  const studio = fakeFoldersStudio();
  studio.addProject('poster');
  studio.addProject('banner');
  return studio;
}

/** Types the new gallery and waits for the choice. */
async function askToMove(to = 'F:\\New'): Promise<void> {
  typeAndLeave('gallery', to);
  await until(() => {
    expect(find('[data-testid="folder-choice"]')).not.toBeNull();
  });
}

describe('changing the gallery: the choice', () => {
  it('writes at once when no project lies in the gallery in force', async () => {
    const studio = fakeFoldersStudio();
    studio.gallery.studio.projects = [];
    await openFolders(studio);
    typeAndLeave('gallery', 'F:\\New');
    await until(() => {
      expect(studio.sets).toEqual([{ gallery: 'F:\\New' }]);
    });
    expect(find('[data-testid="folder-choice"]')).toBeNull();
    expect(studio.moves).toEqual([]);
  });

  it('writes at once when the projects lie elsewhere than in the gallery', async () => {
    const studio = fakeFoldersStudio();
    studio.gallery.studio.projects = [];
    studio.addProject('away', 'D:\\somewhere\\away');
    await openFolders(studio);
    typeAndLeave('gallery', 'F:\\New');
    await until(() => {
      expect(studio.sets).toHaveLength(1);
    });
    expect(find('[data-testid="folder-choice"]')).toBeNull();
  });

  it('«Перенести» sends one gallery.move and no settings.set', async () => {
    const studio = threeProjects();
    await openFolders(studio);
    await askToMove();
    pressButton('folder-move');
    await until(() => {
      expect(studio.moves).toEqual([{ to: 'F:\\New' }]);
    });
    expect(studio.sets).toEqual([]);
    await notesHave('gallery', w().web.entities.galleryMove.moving);
  });

  it('shows the old folder’s weight with the two answers, «Почати з порожньої» and «Перенести»', async () => {
    const studio = threeProjects();
    await openFolders(studio);
    await askToMove();
    const words = w().web.widgets.cSettingsFolders;
    expect(text('[data-testid="folder-old"]')).toBe(words.inOld(projectCount(3)));
    expect(text('[data-testid="folder-only-new"]')).toBe(words.startEmpty);
    expect(text('[data-testid="folder-move"]')).toBe(words.move);
    // until a button is pressed Onart keeps working with the old folder
    expect(studio.sets).toEqual([]);
    expect(studio.moves).toEqual([]);
  });

  it('writes the new folder at once, with no row of a move, when the studio says nothing of ours lies in the old one', async () => {
    const studio = threeProjects();
    await openFolders(studio);
    await askToMove();
    studio.refuseNextMove({
      code: 'CONFLICT',
      message: 'English',
      data: { reason: 'nothing-to-move' },
    });
    pressButton('folder-move');
    await until(() => {
      expect(studio.sets).toEqual([{ gallery: 'F:\\New' }]);
    });
    expect(find('[data-testid="folder-bar"]')).toBeNull();
    expect(find('[data-testid="folder-refusal"]')).toBeNull();
  });

  it('«Використати нову теку» sends one settings.set, toasts «Теку змінено» and takes it back', async () => {
    const studio = threeProjects();
    await openFolders(studio);
    await askToMove();
    pressButton('folder-only-new');
    await until(() => {
      expect(studio.sets).toEqual([{ gallery: 'F:\\New' }]);
    });
    expect(studio.moves).toEqual([]);
    await until(() => {
      expect(toasts().some((toast) => toast.includes(w().common.folderChanged))).toBe(true);
    });
    expect(find('[data-testid="folder-choice"]')).toBeNull();
    await until(() => {
      expect(field('gallery').value).toBe('F:\\New');
    });

    toastUndo('Теку змінено').click();
    await until(() => {
      // it was unset before: undo forgets the key
      expect(studio.sets).toEqual([{ gallery: 'F:\\New' }, { gallery: '' }]);
    });
    await until(() => {
      expect(field('gallery').value).toBe('');
    });
  });

  it('puts back the earlier gallery when the undo follows a change of a configured one', async () => {
    const studio = threeProjects();
    studio.settings = { ...studio.settings, paths: { gallery: 'E:\\out' } };
    await openFolders(studio);
    await askToMove('F:\\New');
    pressButton('folder-only-new');
    await until(() => {
      expect(toasts().some((toast) => toast.includes(w().common.folderChanged))).toBe(true);
    });
    toastUndo('Теку змінено').click();
    await until(() => {
      expect(studio.sets.at(-1)).toEqual({ gallery: 'E:\\out' });
    });
  });

  it('takes the choice back on Esc and keeps the page open', async () => {
    const studio = threeProjects();
    const { router } = await openFolders(studio);
    await askToMove();
    const event = escape(onPage('[data-testid="folder-move"]'));
    expect(event.defaultPrevented).toBe(true);
    await until(() => {
      expect(find('[data-testid="folder-choice"]')).toBeNull();
      expect(field('gallery').value).toBe('');
    });
    expect(studio.sets).toEqual([]);
    expect(studio.moves).toEqual([]);
    expect(router.currentRoute.value.query.settings).toBe('app');
  });

  it('drops the choice when the text is edited again', async () => {
    const studio = threeProjects();
    await openFolders(studio);
    await askToMove();
    typeAndLeave('gallery', 'G:\\Other');
    await until(() => {
      expect(text('[data-testid="folder-move"]')).toBe(w().web.widgets.cSettingsFolders.move);
    });
    expect(studio.moves).toEqual([]);
    pressButton('folder-move');
    await until(() => {
      expect(studio.moves).toEqual([{ to: 'G:\\Other' }]);
    });
  });

  it('shows a refusal of the move under the row and keeps the typed text', async () => {
    const studio = threeProjects();
    await openFolders(studio);
    await askToMove();
    studio.refuseNextMove({
      message: 'English',
      data: { key: 'to', reason: 'occupied', path: 'F:\\New\\x.png' },
    });
    pressButton('folder-move');
    await notesHave('gallery', 'У теці вже інші файли');
    expect(field('gallery').value).toBe('F:\\New');
    expect(find('[data-testid="folder-choice"]')).toBeNull();
  });

  it('tells «Перенесення вже триває» in a toast, never as a row, and reads the status again', async () => {
    const studio = threeProjects();
    await openFolders(studio);
    await askToMove();
    const before = studio.statusCalls();
    studio.refuseNextMove({ code: 'CONFLICT', message: 'English', data: { reason: 'running' } });
    pressButton('folder-move');
    await until(() => {
      expect(toasts()).toContain(w().web.widgets.cSettingsFolders.refusal.running);
    });
    expect(notes('gallery')).not.toContain(w().web.widgets.cSettingsFolders.refusal.running);
    await until(() => {
      expect(studio.statusCalls()).toBeGreaterThan(before);
    });
  });
});
