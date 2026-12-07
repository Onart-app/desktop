import { describe, expect, it } from 'vitest';

import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import { until } from '../testing/until.ts';
import {
  choiceOpen,
  openFolders,
  pressButton,
  typeAndLeave,
  useFoldersHarness,
} from './folders-harness.ts';
import { find, openSectionAt } from './settings-harness.ts';

import type { FoldersStudio } from '../testing/folders-studio.ts';

useFoldersHarness();

const GIB = 1024 ** 3;

/** A studio whose models folder and engines' root lie in one folder, `E:\Studio`, with files in both. */
async function rootedStudio(): Promise<FoldersStudio> {
  const studio = fakeFoldersStudio();
  studio.pathsInForce = {
    ...studio.pathsInForce,
    models: 'E:\\Studio\\models',
    engine: 'E:\\Studio\\engines',
  };
  studio.folders = {
    ...studio.folders,
    models: { path: 'E:\\Studio\\models', bytes: 40 * GIB, free: 120 * GIB },
    engine: { path: 'E:\\Studio\\engines', bytes: 5 * GIB, free: 120 * GIB },
  };
  studio.room = { bytes: 45 * GIB, free: 120 * GIB };
  await openSectionAt('/settings/engine', 'settings-folders', studio);
  await until(() => {
    expect(find('[data-testid="folder-root"]')).not.toBeNull();
  });
  return studio;
}

describe('the Onart folder on the engine page', () => {
  it('stands for the models and the engine while they lie in one folder', async () => {
    await rootedStudio();
    expect(find('[data-testid="folder-models"]')).toBeNull();
    expect(find('[data-testid="folder-engine"]')).toBeNull();
  });

  it('keeps the two rows of the models and the engine when they lie in different folders', async () => {
    await openFolders(fakeFoldersStudio(), 'engine');
    expect(find('[data-testid="folder-engine"]')).not.toBeNull();
    expect(find('[data-testid="folder-root"]')).toBeNull();
  });

  it('asks for a folder with files, and only «Перенести» starts one move of the root', async () => {
    const studio = await rootedStudio();
    typeAndLeave('root', 'F:\\Studio');
    await choiceOpen();
    expect(studio.folderMoves).toEqual([]);
    expect(studio.sets).toEqual([]);

    pressButton('folder-move');
    await until(() => {
      expect(studio.folderMoves).toEqual([{ kind: 'root', to: 'F:\\Studio' }]);
    });
    expect(studio.sets).toEqual([]);
  });

  it('«Почати з порожньої» writes both folders below the new one in one settings.set', async () => {
    const studio = await rootedStudio();
    typeAndLeave('root', 'F:\\Studio');
    await choiceOpen();

    pressButton('folder-only-new');
    await until(() => {
      expect(studio.sets).toEqual([
        { models: 'F:\\Studio\\models', engine: 'F:\\Studio\\engines' },
      ]);
    });
    expect(studio.folderMoves).toEqual([]);
  });
});
