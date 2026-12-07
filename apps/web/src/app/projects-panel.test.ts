import { describe, expect, it } from 'vitest';

import { click, need } from './gallery-harness.ts';
import { openProjects, typeInto, useProjectsHarness } from './projects-harness.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';

useProjectsHarness();

const open = () => openProjects(fakeProjectsStudio());

describe('the new project', () => {
  it('is made at once, and the ✓ of its open name renames it once there is a different text', async () => {
    const { root, studio } = await open();

    click(need(root, '[data-testid="new-project"]'));
    await until(() => {
      expect(studio.added).toHaveLength(1);
    });
    await until(() => {
      expect(root.querySelector('.c-nav-row .c-name-field__input')).not.toBeNull();
    });
    expect(root.querySelector('.c-nav-row .c-name-field__check:not([aria-hidden])')).toBeNull();

    typeInto(need(root, '.c-nav-row .c-name-field__input') as HTMLInputElement, 'Logo');
    await until(() => {
      expect(
        root.querySelector('.c-nav-row .c-name-field__check:not([aria-hidden])'),
      ).not.toBeNull();
    });

    click(need(root, '.c-nav-row .c-name-field__check:not([aria-hidden])'));
    await until(() => {
      expect(studio.renamed).toEqual([expect.objectContaining({ name: 'Logo' })]);
    });
  });
});
