import { DEFAULT_PROJECT_NAME } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { setLanguage, w } from '../shared/i18n/index.ts';
import { need } from './gallery-harness.ts';
import { key, openProjects, toastText, typeInto, useProjectsHarness } from './projects-harness.ts';
import { fakeProjectsStudio } from '../testing/projects-studio.ts';
import { until } from '../testing/until.ts';

useProjectsHarness();

const open = (path?: (bannerId: string) => string) => openProjects(fakeProjectsStudio(), path);

const title = (root: ParentNode): HTMLInputElement =>
  need(root, '.c-gallery-toolbar__title input') as HTMLInputElement;

describe('the gallery toolbar’s project name', () => {
  it('Enter stores the new name of the open project', async () => {
    const { root, studio, banner } = await open();
    await until(() => {
      expect(root.querySelector('.c-gallery-toolbar__count')).not.toBeNull();
    });

    typeInto(title(root), 'Logo');
    // the ✓ takes the count's place in the same slot
    await until(() => {
      expect(root.querySelector('.c-gallery-toolbar__count[aria-hidden="true"]')).toBeNull();
      expect(root.querySelector('.c-name-field__aside[aria-hidden="true"]')).not.toBeNull();
    });
    key(title(root), 'Enter');

    await until(() => {
      expect(studio.renamed).toEqual([{ id: banner.id, name: 'Logo' }]);
    });
  });

  it('keeps the old name on Esc and calls nothing', async () => {
    const { root, studio } = await open();

    typeInto(title(root), 'Logo');
    key(title(root), 'Escape');

    await until(() => {
      expect(title(root).value).toBe('Banner');
    });
    expect(studio.renamed).toEqual([]);
  });

  it('does not send a taken name, says it in the field and keeps the text', async () => {
    const { root, studio } = await open();

    typeInto(title(root), 'Poster');
    key(title(root), 'Enter');

    await until(() => {
      expect(title(root).getAttribute('aria-invalid')).toBe('true');
    });
    expect(studio.renamed).toEqual([]);
    expect(title(root).value).toBe('Poster');
  });

  it('still toasts the studio’s refusal of a name the list did not know', async () => {
    const { root, studio } = await open();
    studio.refuseNext.rename = { code: 'CONFLICT', reason: 'name-taken' };

    typeInto(title(root), 'Fresh');
    key(title(root), 'Enter');

    await until(() => {
      expect(toastText()).toContain(w().common.nameTaken);
    });
    expect(title(root).value).toBe('Fresh');
  });
});

describe('the toolbar’s name of a project the studio seeded', () => {
  afterEach(async () => {
    await setLanguage('uk', ['uk-UA']);
  });

  /** The studio's world with «Банер» stored under `name`, opened on it in `language`. */
  async function openNamed(language: 'uk' | 'en', name: string) {
    await setLanguage(language, [language === 'uk' ? 'uk-UA' : 'en-US']);
    const world = fakeProjectsStudio();
    world.banner.name = name;
    const shown =
      name === DEFAULT_PROJECT_NAME ? w().web.shared.lib.seedNames.defaultProject : name;
    return {
      ...(await openProjects(world, undefined, ['Sandbox', shown, world.poster.name])),
      shown,
    };
  }

  it.each(['uk', 'en'] as const)(
    'opens with the word of the seed and writes nothing for it unchanged, in %s',
    async (language) => {
      const { root, studio, banner, shown } = await openNamed(language, DEFAULT_PROJECT_NAME);
      await until(() => {
        expect(title(root).value).toBe(shown);
      });
      key(title(root), 'Enter');
      typeInto(title(root), shown);
      key(title(root), 'Enter');
      typeInto(title(root), 'Logo');
      key(title(root), 'Enter');
      await until(() => {
        expect(studio.renamed).toEqual([{ id: banner.id, name: 'Logo' }]);
      });
    },
  );

  it.each(['uk', 'en'] as const)(
    'shows a seed he renamed by his name and stores a new one as typed, in %s',
    async (language) => {
      const { root, studio, banner } = await openNamed(language, 'Studio A');
      await until(() => {
        expect(title(root).value).toBe('Studio A');
      });
      typeInto(title(root), 'Studio B');
      key(title(root), 'Enter');
      await until(() => {
        expect(studio.renamed).toEqual([{ id: banner.id, name: 'Studio B' }]);
      });
    },
  );
});
