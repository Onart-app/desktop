import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { frameMenuEntries } from './frame-menu.ts';

import { flatMenu, menuLabels } from '../../testing/menu-flat.ts';

describe('frameMenuEntries with a model that takes named pictures', () => {
  it('has a row per named input right after «У референси», answered as `image:<name>`, and none for a model with no such input', () => {
    const options = { allLiked: false, allDisliked: false };
    const plain = frameMenuEntries(1, options);
    const entries = frameMenuEntries(1, {
      ...options,
      imageInputs: [{ name: 'control', label: 'Контроль' }],
    });

    const values = flatMenu(entries).map((entry) =>
      typeof entry === 'string' || !('value' in entry) ? null : entry.value,
    );
    expect(values.indexOf('image:control')).toBe(values.indexOf('ref') + 1);
    expect(
      flatMenu(plain).some(
        (entry) => typeof entry === 'object' && 'value' in entry && entry.value === 'image:control',
      ),
    ).toBe(false);
    expect(menuLabels(entries)).toContain(
      w().web.features.frameActions.rows.asInput(
        w().common.imageInputs.control?.toLowerCase() ?? '',
      ),
    );
  });
});
