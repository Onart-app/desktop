import { DEFAULT_PROJECT_NAME } from '@onart/contracts';
import { afterEach, describe, expect, it } from 'vitest';

import { setLanguage, w } from '../../shared/i18n/index.ts';
import { clearToasts, toasts } from '../../shared/ui/index.ts';
import { noteRevivedName } from './revived.ts';

afterEach(async () => {
  clearToasts();
  await setLanguage('uk', ['uk-UA']);
});

describe('a project back from the trash', () => {
  it('says nothing when it kept its stored name, though the window words a seed’s name', async () => {
    await setLanguage('en', ['en-US']);
    noteRevivedName(DEFAULT_PROJECT_NAME, { name: DEFAULT_PROJECT_NAME });
    expect(toasts).toHaveLength(0);
  });

  it('says the name it came back as, both names as the window says them', async () => {
    await setLanguage('en', ['en-US']);
    noteRevivedName(DEFAULT_PROJECT_NAME, { name: `${DEFAULT_PROJECT_NAME} 2` });
    const collection = w().web.shared.lib.seedNames.defaultProject;
    expect(toasts.map((one) => one.text)).toEqual([
      w().web.entities.project.acts.revived(`${collection} 2`, collection),
    ]);
  });
});
