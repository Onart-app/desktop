import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { formatGb } from '../shared/lib/index.ts';
import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import { until } from '../testing/until.ts';
import {
  choiceOpen,
  notesHave,
  openFolders,
  pressButton,
  text,
  toastUndo,
  toasts,
  typeAndLeave,
  useFoldersHarness,
} from './folders-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage } from './settings-harness.ts';

import type { FoldersStudio } from '../testing/folders-studio.ts';

useFoldersHarness();

const GIB = 1024 ** 3;
/** What a move of the models folder would weigh, and the room on the target's drive. */
const ROOM = { bytes: 40 * GIB, free: 120 * GIB };

/** A studio whose move ask knows the size and the room, with the «Локальний рушій» section open on its folders. */
async function askingStudio(): Promise<FoldersStudio> {
  const studio = fakeFoldersStudio();
  studio.room = ROOM;
  await openFolders(studio, 'engine');
  return studio;
}

/** Types a new folder into a row and waits for the ask. */
async function ask(key: 'models' | 'engine', to = 'F:\\New'): Promise<void> {
  typeAndLeave(key, to);
  await choiceOpen();
}

describe('the models and engine folders: the ask', () => {
  it('names what the old folder holds, with «Почати з порожньої» and «Перенести», for each folder', async () => {
    const studio = await askingStudio();
    for (const key of ['models', 'engine'] as const) {
      await ask(key);
      const words = w().web.widgets.cSettingsFolders;
      expect(text('[data-testid="folder-old"]')).toBe(words.inOld(formatGb(ROOM.bytes)));
      expect(text('[data-testid="folder-move"]')).toBe(words.move);
      expect(text('[data-testid="folder-only-new"]')).toBe(words.startEmpty);
      expect(studio.sets).toEqual([]);
      // the stored folder typed back takes the ask back
      typeAndLeave(key, '');
      await until(() => {
        expect(find('[data-testid="folder-choice"]')).toBeNull();
      });
    }
  });

  it('«Перенести» sends one folders.move of that kind and no settings.set', async () => {
    const studio = await askingStudio();
    await ask('models');
    pressButton('folder-move');
    await until(() => {
      expect(studio.folderMoves).toEqual([{ kind: 'models', to: 'F:\\New' }]);
    });
    expect(studio.sets).toEqual([]);
    expect(studio.moves).toEqual([]);
  });
});

describe('the models and engine folders: progress and cancel', () => {
  it('shows the copy from the event and stops it with «Скасувати» until the folder in force switches', async () => {
    const studio = await askingStudio();
    await ask('engine');
    pressButton('folder-move');
    await until(() => {
      expect(find('[data-testid="folder-bar"]')).not.toBeNull();
    });
    // a little past the half of the 18,2GB the studio fakes: percents floor, so a copy a byte short of half would read 49
    studio.copyingFolder({ filesDone: 620, bytesDone: Math.round(9.2 * GIB) });
    await until(() => {
      expect(onPage('[data-testid="folder-bar"]').getAttribute('aria-valuenow')).toBe('50');
    });

    pressButton('folder-cancel');
    await until(() => {
      expect(studio.cancels).toBe(1);
    });
    studio.emitFolderMove({
      ...(studio.folderStatus as Extract<typeof studio.folderStatus, { state: 'moving' }>),
      phase: 'switching',
      cancellable: false,
    });
    await notesHave('engine', w().web.entities.environment.llamaSteps.switch);
    expect(find('[data-testid="folder-cancel"]')).toBeNull();
  });

  it('«Зупинити» returns the row to rest: no bar, no result line, the old folder in use', async () => {
    const studio = await askingStudio();
    await ask('models');
    pressButton('folder-move');
    await until(() => {
      expect(find('[data-testid="folder-bar"]')).not.toBeNull();
    });
    const before = studio.pathsInForce.models ?? '';
    pressButton('folder-cancel');
    await until(() => {
      expect(studio.cancels).toBe(1);
    });
    studio.emitFolderMove({
      state: 'failed',
      kind: 'models',
      from: before,
      to: 'F:\\New',
      reason: 'stopped',
      cause: 'cancelled',
      copied: 0,
      stayed: 0,
    });
    await until(() => {
      expect(find('[data-testid="folder-bar"]')).toBeNull();
    });
    expect(find('[data-testid="folder-failed"]')).toBeNull();
    expect(find('[data-testid="folder-old"]')).toBeNull();
    expect(studio.pathsInForce.models).toBe(before);
  });

  it('reads a move already running from folders.status when the page opens, on its own row only', async () => {
    const studio = fakeFoldersStudio();
    studio.folderStatus = {
      state: 'moving',
      kind: 'models',
      from: 'E:\\MyStudio\\data\\models',
      to: 'F:\\New',
      phase: 'copying',
      files: 10,
      filesDone: 2,
      bytes: 100,
      bytesDone: 20,
      cancellable: true,
    };
    await openFolders(studio, 'engine');
    await until(() => {
      expect(find('[data-testid="folder-models"] [data-testid="folder-bar"]')).not.toBeNull();
    });
    expect(find('[data-testid="folder-engine"] [data-testid="folder-bar"]')).toBeNull();
  });
});

describe('the models and engine folders: the move back', () => {
  it('a done move is only the new path; the toast’s «Скасувати» moves the files back, for each folder', async () => {
    const studio = await askingStudio();
    for (const key of ['models', 'engine'] as const) {
      const before = studio.pathsInForce[key];
      await ask(key);
      pressButton('folder-move');
      await until(() => {
        expect(find(`[data-testid="folder-${key}"] [data-testid="folder-bar"]`)).not.toBeNull();
      });
      studio.finishFolderMove();
      await until(() => {
        expect(find(`[data-testid="folder-${key}"] [data-testid="folder-bar"]`)).toBeNull();
        expect(toasts().some((toast) => toast.includes(w().common.folderChanged))).toBe(true);
      });
      expect(find(`[data-testid="folder-${key}"] [data-testid="folder-old"]`)).toBeNull();
      click(toastUndo(w().common.folderChanged));
      await until(() => {
        expect(studio.folderMoves.at(-1)).toEqual({ kind: key, from: 'F:\\New', to: before });
      });
      studio.finishFolderMove();
      await until(() => {
        expect(studio.pathsInForce[key]).toBe(before);
      });
    }
  });
});
