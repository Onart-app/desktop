import { describe, expect, it } from 'vitest';

import { trashMenuEntries, trashViewAction } from './frame-menu.ts';

import { w } from '../../shared/i18n/index.ts';
import { flatMenu, menuLabels } from '../../testing/menu-flat.ts';

const labels = menuLabels;
const purge = (): string => w().web.features.frameActions.rows.purge;
const restore = (): string => w().common.restore;

describe('the trash view menu', () => {
  it('counts the rows that act on a selection and drops the one-frame ones', () => {
    expect(labels(trashMenuEntries(3))).toEqual([
      `${w().web.features.frameActions.rows.save} (3)`,
      '---',
      `${restore()} (3)`,
      `${purge()} (3)`,
    ]);
  });

  it('has no «Видалити назавжди» for a guest, and no key on the phone sheet', () => {
    expect(labels(trashMenuEntries(1, { canPurge: false })).at(-1)).toBe(restore());
    const sheet = trashMenuEntries(1, { sheet: true });
    expect(labels(sheet).at(-1)).toBe(purge());
    expect(flatMenu(sheet).some((entry) => typeof entry !== 'string' && 'kbd' in entry)).toBe(
      false,
    );
  });

  it('turns Del into «Видалити назавжди» and takes only the keys of what a trashed frame can do', () => {
    expect(trashViewAction('trash')).toBe('purge');
    for (const action of [
      'open',
      'prompt',
      'save',
      'reveal',
      'copy-image',
      'copy-prompt',
      'copy-seed',
    ] as const) {
      expect(trashViewAction(action)).toBe(action);
    }
    for (const action of [
      'ref',
      'like',
      'dislike',
      'edit',
      'upscale',
      'cutout',
      'detail',
      'comment',
    ] as const) {
      expect(trashViewAction(action)).toBeNull();
    }
  });
});
