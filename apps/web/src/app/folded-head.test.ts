import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { click, need } from './gallery-harness.ts';
import { menuRow, menuRows, openProjects, useProjectsHarness } from './projects-harness.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';

useProjectsHarness();

// The left panel folded keeps its head in the gallery's top line (the test's window is narrow, so the page starts folded): the workspace's
// mark, name and chevron, the toggle, a separator, then the collection's name with its bare count and a chooser of the workspace's collections.

const open = () => openProjects(fakeProjectsStudio());

const count = (root: ParentNode): string | undefined =>
  root.querySelector('.c-gallery-toolbar__count')?.textContent;

describe('the folded left panel', () => {
  it('still opens the workspace menu from the name', async () => {
    const { root } = await open();

    click(need(root, '[data-testid="workspace-head"]'));

    await until(() => {
      expect(menuRows()).toContain(w().web.entities.workspace.menu.newWorkspace);
    });
  });

  it('says the collection’s bare count, and lists the workspace’s collections from the chooser', async () => {
    const world = fakeProjectsStudio();
    const { root, router, poster } = await openProjects(world);

    await until(() => {
      expect(count(root)).toBe('2');
    });
    click(need(root, '[data-testid="collection-chooser"]'));
    await until(() => {
      expect(menuRows()).toEqual(
        expect.arrayContaining(['Sandbox', world.banner.name, world.poster.name]),
      );
    });
    click(menuRow(poster.name));

    await until(() => {
      expect(router.currentRoute.value.params.projectId).toBe(poster.id);
    });
  });
});
