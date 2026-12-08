import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { helperRow } from '../testing/helper-row.ts';
import { useLocalTypeStore } from '../entities/local-models/index.ts';
import { fakeSettingsStudio } from '../testing/settings-studio.ts';
import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, openSectionAt, useSectionHarness } from './settings-harness.ts';

import type { HelperRow } from '@onart/contracts';
import type { StudioClient as Client } from '../shared/api/index.ts';

useSectionHarness();

/** A fake studio whose helper catalog lists `rows`. */
function studioWith(rows: HelperRow[]) {
  const studio = fakeSettingsStudio();
  const base = studio.gallery.studio.client as unknown as Record<string, Record<string, unknown>>;
  studio.gallery.studio.client = {
    ...base,
    helpers: {
      ...base.helpers,
      list: () =>
        Promise.resolve({
          items: rows,
          total: rows.length,
          next: null,
          hidden: 0,
          fetch: { state: 'fresh' },
        }),
      detail: () => Promise.reject(new Error('no such row')),
    },
  } as unknown as Client;
  return studio;
}

const cell = (kind: string): HTMLElement => onPage(`[data-testid="helper-cell-${kind}"]`);

describe('the helper cells of «Локальний рушій»', () => {
  it('read «немає» with no model installed, and «Знайти в каталозі» opens the catalog at the kind', async () => {
    // the default is in the catalog, not on this PC: the cell never offers it
    const m = await openSectionAt(
      '/settings/engine',
      'settings-helper-picks',
      studioWith([helperRow()]),
    );
    await until(() => {
      expect(cell('upscaler').textContent).toContain(w().web.entities.helpers.none);
    });
    expect(cell('cutout').textContent).toContain(w().web.entities.helpers.none);

    click(cell('cutout'));
    await until(() => {
      expect(find('[role="menu"]')).not.toBeNull();
    });
    const menu = onPage('[role="menu"]');
    expect(menu.textContent).toContain(w().web.entities.helpers.noModels);
    expect(menu.textContent).not.toContain('Remacri');
    click(
      [...menu.querySelectorAll('[role="menuitem"]')].find((row) =>
        row.textContent.includes('Знайти в каталозі'),
      ) ?? menu,
    );

    await until(() => {
      expect(m.router.currentRoute.value.query.settings).toBe('local-models');
    });
    expect(useLocalTypeStore().type).toBe('cutout');
  });
});
