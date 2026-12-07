import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { fakeFoldersStudio } from '../testing/folders-studio.ts';
import { useFoldersHarness } from './folders-harness.ts';
import { find, onPage, openApp } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useFoldersHarness();

/** Adds a project through the left panel's «Нова колекція», which makes it at once. */
async function addProject(): Promise<void> {
  await until(() => {
    expect(find('[data-testid="new-project"]')).not.toBeNull();
  });
  onPage('[data-testid="new-project"]').click();
}

describe('a new project and its folder', () => {
  it('names no folder: the studio makes it in the place of the workspace on screen', async () => {
    const studio = fakeFoldersStudio();
    await openApp(`/p/${studio.project}`, studio);
    await until(() => {
      expect(studio.gets()).toBeGreaterThan(0);
    });
    await addProject();
    await until(() => {
      expect(studio.gallery.studio.added).toEqual([
        {
          slug: 'nova-kolektsiia',
          name: w().web.entities.project.newCollection,
          workspaceId: MAIN_WORKSPACE_ID,
        },
      ]);
    });
  });

  it('is made with no project left at all', async () => {
    const studio = fakeFoldersStudio();
    studio.gallery.studio.projects = [];
    await openApp('/', studio);
    await until(() => {
      expect(studio.gets()).toBeGreaterThan(0);
    });
    await addProject();
    await until(() => {
      expect(studio.gallery.studio.added).toEqual([
        {
          slug: 'nova-kolektsiia',
          name: w().web.entities.project.newCollection,
          workspaceId: MAIN_WORKSPACE_ID,
        },
      ]);
    });
  });
});
