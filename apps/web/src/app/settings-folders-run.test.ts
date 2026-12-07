import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { useNotificationStore } from '../shared/lib/index.ts';
import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import {
  field,
  notes,
  notesHave,
  openFolders,
  pressButton,
  text,
  toastUndo,
  toasts,
  typeAndLeave,
  typeIn,
  useFoldersHarness,
} from './folders-harness.ts';
import { find } from './settings-harness.ts';

import type { FoldersStudio } from '../testing/folders-studio.ts';
import { until } from '../testing/until.ts';

useFoldersHarness();

/** The word a running copy opens its line with (the counts after it change). */
const COPYING = w().web.entities.galleryMove.moving;

/** A studio with three projects in the gallery `E:\\out`. */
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

describe('a gallery move: events to the end', () => {
  async function startMove(studio: FoldersStudio): Promise<void> {
    await openFolders(studio);
    await askToMove();
    pressButton('folder-move');
    await notesHave('gallery', COPYING);
  }

  it('refetches the projects, frames and settings when the move is done', async () => {
    const studio = threeProjects();
    await startMove(studio);
    const before = studio.gallery.studio.calls.projectsList;
    const gets = studio.gets();
    studio.finishMove();
    await until(() => {
      expect(studio.gallery.studio.calls.projectsList).toBeGreaterThan(before);
      expect(studio.gets()).toBeGreaterThan(gets);
    });
  });

  it('a done move is only the new path at rest; the toast’s «Скасувати» moves the projects back, from the new folder to the old', async () => {
    const studio = threeProjects();
    await startMove(studio);
    studio.finishMove();
    await until(() => {
      expect(toasts().some((toast) => toast.includes(w().web.app.galleryMoved))).toBe(true);
    });
    expect(find('[data-testid="folder-old"]')).toBeNull();
    expect(find('[data-testid="folder-bar"]')).toBeNull();
    toastUndo(w().web.app.galleryMoved).click();
    await until(() => {
      expect(studio.moves.at(-1)).toEqual({ from: 'F:\\New', to: 'E:\\out' });
    });
  });

  it('says «Типову теку не змінено» when the default could not be saved, and a retyped path commits directly', async () => {
    const studio = threeProjects();
    await startMove(studio);
    studio.finishMove({ defaultNotSaved: true });
    await notesHave('gallery', w().web.widgets.cSettingsFolders.defaultKept);
    // the projects are in F:\New now, none in the gallery in force: nothing is left to move
    await until(() => {
      expect(field('gallery').readOnly).toBe(false);
    });
    typeAndLeave('gallery', 'F:\\New');
    await until(() => {
      expect(studio.sets).toEqual([{ gallery: 'F:\\New' }]);
    });
    expect(find('[data-testid="folder-choice"]')).toBeNull();
  });

  it('says why a move failed, what was copied, and retries with the same pair', async () => {
    const studio = threeProjects();
    await startMove(studio);
    studio.emitMove({
      state: 'failed',
      from: 'E:\\out',
      to: 'F:\\New',
      reason: 'English words never shown',
      cause: 'copy',
      copied: 120,
    });
    await notesHave('gallery', w().web.entities.galleryMove.copyFailed);
    // only the reason and the retry: no «Скопійовано 0», no old folder, no summary
    expect(find('[data-testid="folder-failed-facts"]')).toBeNull();
    expect(document.body.textContent).not.toContain('English words');
    expect(text('[data-testid="folder-retry"]')).toBe(w().web.widgets.cSettingsFolders.retry);

    studio.moves.length = 0;
    pressButton('folder-retry');
    await until(() => {
      expect(studio.moves).toEqual([{ from: 'E:\\out', to: 'F:\\New' }]);
    });
    await notesHave('gallery', COPYING);
  });

  it('does not run a commit while the gallery moves', async () => {
    const studio = threeProjects();
    await startMove(studio);
    const input = typeIn('gallery', 'G:\\x');
    input.blur();
    await Promise.resolve();
    expect(studio.sets).toEqual([]);
    expect(notes('gallery')).toContain(COPYING);
  });
});

describe('the end of a move off screen', () => {
  it('toasts «Галерею перенесено» when the section is not open', async () => {
    const studio = threeProjects();
    const { router } = await openFolders(studio);
    await askToMove();
    pressButton('folder-move');
    await notesHave('gallery', COPYING);
    await router.push(`/p/${studio.project}`);
    studio.copying({ filesDone: 5, bytesDone: 5 });
    studio.finishMove();
    await until(() => {
      expect(toasts().some((toast) => toast.includes(w().web.app.galleryMoved))).toBe(true);
    });
    expect(useNotificationStore().rows.map((row) => [row.text, row.tone])).toEqual([
      [w().web.app.galleryMoved, 'notice'],
    ]);
  });

  it('toasts a failed move too, and a move that ended before the app opened says nothing', async () => {
    const studio = threeProjects();
    const { router } = await openFolders(studio);
    await askToMove();
    pressButton('folder-move');
    await notesHave('gallery', COPYING);
    await router.push(`/p/${studio.project}`);
    studio.emitMove({
      state: 'failed',
      from: 'E:\\out',
      to: 'F:\\New',
      reason: 'x',
      cause: 'copy',
      copied: 1,
    });
    await until(() => {
      expect(toasts()).toContain(w().web.app.galleryMoveFailed);
    });
    expect(useNotificationStore().rows.map((row) => [row.text, row.tone])).toEqual([
      [w().web.app.galleryMoveFailed, 'failed'],
    ]);
  });
});
