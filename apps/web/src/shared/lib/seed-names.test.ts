import {
  ANONYMOUS_PROJECT_NAME,
  ANONYMOUS_PROJECT_SLUG,
  ANONYMOUS_WORKSPACE_NAME,
  BUILTIN_NEGATIVES,
  DEFAULT_PROJECT_NAME,
  MAIN_WORKSPACE_ID,
} from '@onart/contracts';
import { uk } from '@onart/i18n';
import { afterEach, describe, expect, it } from 'vitest';

import { setLanguage, w } from '../i18n/index.ts';
import { presetName, projectName, workspaceName } from './seed-names.ts';

const seeds = () => w().web.shared.lib.seedNames;
const MAIN = { id: MAIN_WORKSPACE_ID, name: uk.web.shared.lib.seedNames.mainWorkspace };
const [FIRST_NEGATIVE] = BUILTIN_NEGATIVES;

afterEach(async () => {
  await setLanguage('uk', ['uk-UA']);
});

describe('the names the studio seeds', () => {
  it.each(['uk', 'en'] as const)(
    'read the tree’s word while the stored name is the seed’s, in %s',
    async (language) => {
      await setLanguage(language, [language === 'uk' ? 'uk-UA' : 'en-US']);
      expect(workspaceName(MAIN)).toBe(seeds().mainWorkspace);
      expect(projectName({ name: DEFAULT_PROJECT_NAME })).toBe(seeds().defaultProject);
      expect(projectName({ name: `${DEFAULT_PROJECT_NAME} 3` })).toBe(
        `${seeds().defaultProject} 3`,
      );
      expect(presetName(FIRST_NEGATIVE ?? { id: '', name: '' })).toBe(seeds().negatives.general);
      // the session's rows by their kind and slug, whatever language stored them
      expect(
        workspaceName({ id: 'wsp_0000000009', name: ANONYMOUS_WORKSPACE_NAME, kind: 'anonymous' }),
      ).toBe(seeds().anonymousWorkspace);
      expect(projectName({ name: ANONYMOUS_PROJECT_NAME, slug: ANONYMOUS_PROJECT_SLUG })).toBe(
        seeds().anonymousProject,
      );
    },
  );

  it.each(['uk', 'en'] as const)('show a name he gave in its place, in %s', async (language) => {
    await setLanguage(language, [language === 'uk' ? 'uk-UA' : 'en-US']);
    expect(workspaceName({ ...MAIN, name: 'Studio A' })).toBe('Studio A');
    expect(projectName({ name: `${DEFAULT_PROJECT_NAME} two` })).toBe(
      `${DEFAULT_PROJECT_NAME} two`,
    );
    expect(presetName({ id: FIRST_NEGATIVE?.id ?? '', name: 'Mine' })).toBe('Mine');
    // a workspace of his under the seed's text is his name, not the seed
    expect(workspaceName({ id: 'wsp_0000000005', name: MAIN.name, kind: 'normal' })).toBe(
      MAIN.name,
    );
  });
});
