import { beforeEach, describe, expect, it } from 'vitest';

import { installShell } from '../testing/app-studio.ts';
import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import { pickFromPathMenu } from '../testing/path-menu.ts';
import { until } from '../testing/until.ts';
import { field, installPicker, useFoldersHarness } from './folders-harness.ts';
import { find, openApp } from './settings-harness.ts';

import type { FoldersStudio } from '../testing/folders-studio.ts';
import type { StudioClient } from '../shared/api/index.ts';

useFoldersHarness();

/**
 * A studio where ComfyUI is not installed yet (the first run's own), over the folders fake; llama.cpp is not there either
 * unless `llama` says it is.
 */
function firstRunStudio(llama: 'not-supplied' | 'supplied' = 'not-supplied'): FoldersStudio {
  const studio = fakeFoldersStudio();
  const feed = studio.gallery.studio;
  const client = feed.client as unknown as Record<string, Record<string, unknown>>;
  const llamaState =
    llama === 'supplied' ? { state: 'supplied', update: false } : { state: 'not-supplied' };
  feed.client = {
    ...client,
    environment: {
      ...client.environment,
      status: () => Promise.resolve({ state: 'not-installed', llama: llamaState }),
    },
  } as unknown as StudioClient;
  return studio;
}

/** Opens the app on the first-run window and waits for the engine's folder row in it. */
async function openWizard(studio: FoldersStudio) {
  const m = await openApp('/', studio);
  await until(() => {
    expect(find('[data-testid="first-run-box"] [data-testid="folder-engine"]')).not.toBeNull();
  });
  return m;
}

describe('the first run: the engine folder', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('its folder button opens the folder dialog at once, no settings window, and an empty folder switches with no «Перенести»', async () => {
    const asked = installPicker(['F:\\Engines']);
    const studio = firstRunStudio();
    const m = await openWizard(studio);
    await pickFromPathMenu('folder-engine', 'change');
    await until(() => {
      expect(studio.sets).toEqual([{ engine: 'F:\\Engines' }]);
    });
    expect(asked).toEqual(['engine']);
    expect(find('[data-testid="folder-choice"]')).toBeNull();
    expect(m.router.currentRoute.value.query.settings).toBeUndefined();
    expect(find('[data-testid="first-run-box"]')).not.toBeNull();
    await until(() => {
      expect(field('engine').value).toBe('F:\\Engines');
    });
  });

  it('asks «Перенести» for an engines folder that holds llama.cpp, though ComfyUI is not installed yet', async () => {
    installPicker(['F:\\Engines']);
    const studio = firstRunStudio('supplied');
    studio.room = { bytes: 200 * 1024 ** 2, free: 1024 ** 3 };
    await openWizard(studio);
    await pickFromPathMenu('folder-engine', 'change');
    await until(() => {
      expect(find('[data-testid="folder-choice"]')).not.toBeNull();
    });
    expect(studio.sets).toEqual([]);
  });

  it('shows a folder changed anywhere else at once', async () => {
    const studio = firstRunStudio();
    await openWizard(studio);
    studio.settings = { ...studio.settings, paths: { engine: 'G:\\Elsewhere' } };
    studio.pathsInForce = { ...studio.pathsInForce, engine: 'G:\\Elsewhere' };
    studio.emitChanged();
    await until(() => {
      expect(field('engine').value).toBe('G:\\Elsewhere');
    });
  });
});

describe('the first run: the Onart folder of the shell and of the models and engines', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  /** A first run in a packaged app whose shell names `shellRoot`, over models and engines that lie in `E:\Studio`. */
  async function packaged(shellRoot: string): Promise<void> {
    installShell({
      dataFolder: { path: `${shellRoot}\\data`, changeable: true, root: shellRoot },
    });
    const studio = firstRunStudio();
    studio.pathsInForce = {
      ...studio.pathsInForce,
      models: 'E:\\Studio\\models',
      engine: 'E:\\Studio\\engines',
    };
    await openApp('/', studio);
    await until(() => {
      expect(find('[data-testid="first-run-box"] [data-testid="root-folder"]')).not.toBeNull();
    });
  }

  it('draws one «Тека Onart» when both hold one folder', async () => {
    await packaged('E:\\Studio');
    // the folders' own row has had its turn to appear: the studio's settings are read before the engine step draws
    await until(() => {
      expect(find('[data-testid="first-run-box"] [data-testid="engine-step"]')).not.toBeNull();
    });
    expect(find('[data-testid="folder-root"]')).toBeNull();
  });

  it('draws both, each under its own name, when they hold two folders', async () => {
    await packaged('D:\\Elsewhere');
    await until(() => {
      expect(find('[data-testid="folder-root"]')).not.toBeNull();
    });
    expect(find('[data-testid="root-folder"]')).not.toBeNull();
  });
});

describe('a folder with nothing of ours', () => {
  it('a models folder the studio weighs as not there switches at once, with no «Перенести»', async () => {
    installPicker(['F:\\Models']);
    const studio = fakeFoldersStudio();
    studio.folders = {
      ...studio.folders,
      models: { path: 'E:\\MyStudio\\data\\models', bytes: null, free: 1 },
    };
    studio.room = { bytes: null, free: 1 };
    const m = await openApp('/settings/engine', studio);
    await until(() => {
      expect(find('[data-testid="folder-models"]')).not.toBeNull();
    });
    await pickFromPathMenu('folder-models', 'change');
    await until(() => {
      expect(studio.sets).toEqual([{ models: 'F:\\Models' }]);
    });
    expect(find('[data-testid="folder-choice"]')).toBeNull();
    expect(m.router.currentRoute.value.query.settings).toBe('engine');
  });
});
