import { describe, expect, it } from 'vitest';

import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import { pickFromPathMenu } from '../testing/path-menu.ts';
import { until } from '../testing/until.ts';
import { installPicker, useFoldersHarness } from './folders-harness.ts';
import { find, openApp } from './settings-harness.ts';

useFoldersHarness();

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
