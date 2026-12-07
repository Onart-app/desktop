import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { localRepo } from '../testing/loras-local.ts';
import { demoStudio, hubRepo } from '../testing/loras-studio.ts';
import { click } from './gallery-harness.ts';
import { openLoras, rowOf, rowsDrawn, type, useLorasHarness } from './loras-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { until } from '../testing/until.ts';

import type { HardwareSummary } from '@onart/contracts';

useLorasHarness();

const lastCall = (studio: ReturnType<typeof demoStudio>) => studio.hubCalls.at(-1);

/** The counts the popover asked for: the head's provider choice asks for its own beside them, whenever the list is drawn. */
const popoverCounts = (studio: ReturnType<typeof demoStudio>) =>
  studio.facetCalls.filter((call) => call.field !== 'provider');

describe('the «LoRA» section: the list', () => {
  it('keeps the list to the installed LoRAs with «Лише встановлені», local files included', async () => {
    const studio = demoStudio();
    const own = localRepo('styles/ink.safetensors', { base: 'Qwen-Image' }, 'my ink');
    studio.hub.items = [...studio.hub.items, own];
    await openLoras(studio);
    await rowsDrawn(4);
    // a file the hub does not know is a card with the base its header names, the check and its size
    const card = rowOf(own.repo);
    expect(card.querySelector('[data-testid="lora-installed"]')).not.toBeNull();
    expect(card.textContent).toContain('120MB');
    expect(card.textContent).toContain('Qwen-Image');
    expect(studio.hubCalls[0]).toMatchObject({ installed: false });
    click(onPage('[data-testid="catalog-installed"]'));
    await until(() => {
      expect(lastCall(studio)).toMatchObject({ installed: true });
    });
    await rowsDrawn(1);
    // the toggle is not remembered (it is kept only while the settings stay open)
    expect(localStorage.getItem('onart.lora-hub.filters') ?? '{}').not.toContain('installed');
  });

  it('takes 18+ as a field of the filter: «Без 18+» at rest is no tag, and the pick asks the studio and asks for the counts with it', async () => {
    localStorage.removeItem('onart.lora-hub.filters');
    const studio = demoStudio();
    await openLoras(studio);
    await rowsDrawn(2);
    expect(studio.hubCalls[0]).toMatchObject({ filters: { adult: 'hide' } });
    expect(find('[data-testid="catalog-tag-adult"]')).toBeNull();
    expect(find('[data-testid="catalog-filter"] [data-testid="icon-badge"]')).toBeNull();
    await until(() => {
      expect(popoverCounts(studio)).toHaveLength(1);
    });
    click(onPage('[data-testid="catalog-filter"]'));
    await until(() => {
      expect(find('[data-testid="filter-value-only"]')).not.toBeNull();
    });
    expect(popoverCounts(studio)[0]).toMatchObject({ model: 'qwen-image-2.1', narrow: '' });
    click(onPage('[data-testid="filter-value-only"]'));
    await until(() => {
      expect(lastCall(studio)).toMatchObject({ filters: { adult: 'only' } });
    });
    await rowsDrawn(1);
    await until(() => {
      expect(popoverCounts(studio).at(-1)?.filters).toEqual({ adult: 'only' });
    });
    // the tag's × puts the 18+ back at how the catalog opens
    click(onPage('[data-testid="catalog-tag-adult"] button'));
    await until(() => {
      expect(find('[data-testid="catalog-tag-adult"]')).toBeNull();
    });
    await rowsDrawn(2);
  });

  it('offers «Базова модель» only when the studio counts it, and says «Немає моделей для цих фільтрів» when a filter leaves nothing', async () => {
    const studio = demoStudio();
    studio.facets = [
      ...studio.facets,
      {
        field: 'base',
        kind: 'multi',
        values: [
          { value: 'Qwen/Qwen-Image-2.1', count: 3 },
          { value: 'Qwen/Qwen-Image-Edit', count: 2 },
        ],
        more: 0,
      },
    ];
    await openLoras(studio);
    await rowsDrawn(3);
    click(onPage('[data-testid="catalog-filter"]'));
    await until(() => {
      expect(find('[data-testid="filter-field-base"]')).not.toBeNull();
    });
    expect(find('[data-testid="filter-field-triggers"]')).not.toBeNull();
    // a filter that matches nothing
    studio.hub.items = [];
    click(onPage('[data-testid="filter-field-author"]'));
    await until(() => {
      expect(find('[data-testid="filter-value-acme"]')).not.toBeNull();
    });
    click(onPage('[data-testid="filter-value-acme"]'));
    await until(() => {
      expect(find('[data-testid="lora-empty"]')?.textContent).toContain(
        w().web.shared.ui.hub.noModelsForFilters,
      );
    });
  });
});

describe('the «LoRA» section: what this PC runs', () => {
  const noteWith = async (hardware: HardwareSummary) => {
    const studio = demoStudio();
    studio.gallery.studio.status = { ...studio.gallery.studio.status, hardware };
    await openLoras(studio);
    await rowsDrawn(3);
    return find('[data-testid="env-hardware"]');
  };
  const card = (patch: Partial<HardwareSummary>): HardwareSummary => ({
    build: 'cu130',
    tier: 'good',
    budgetMb: 24_576,
    device: { vendor: 'nvidia', name: 'GeForce RTX 3090' },
    warnings: [],
    ...patch,
  });

  it('says a PC with no card does not generate locally and offers the server', async () => {
    const none = await noteWith(card({ tier: 'none', build: 'cpu', budgetMb: null, device: null }));
    expect(none?.textContent).toContain(w().web.entities.environment.hardware.titleNone);
    expect(none?.querySelector('[data-testid="env-connect-server"]')).not.toBeNull();
  });

  it('carries a warning in the same banner as the section’s', async () => {
    const warned = await noteWith(card({ tier: 'small', warnings: ['old-driver'] }));
    expect(warned?.querySelector('[data-testid="env-hardware-warning"]')).not.toBeNull();
  });
});

describe('the wide search', () => {
  it('reaches a LoRA no base lists: the empty list offers it, a press asks the studio, and emptying the field returns to the model’s own list', async () => {
    const studio = demoStudio();
    studio.searches.zzzink = [hubRepo('x/zzzink-style')];
    await openLoras(studio);
    await rowsDrawn(3);
    const field = onPage('[data-testid="catalog-search"]') as HTMLInputElement;

    await type(field, 'zzzink');
    await until(() => {
      expect(find('[data-testid="lora-wide"]')).not.toBeNull();
    });
    expect(studio.hubCalls.filter((call) => call.search !== undefined)).toEqual([]);
    click(onPage('[data-testid="lora-wide"]'));
    await until(() => {
      expect(lastCall(studio)).toMatchObject({ search: 'zzzink', narrow: '' });
    });
    await rowsDrawn(1);
    expect(rowOf('x/zzzink-style')).toBeDefined();

    await type(field, '');
    await rowsDrawn(3);
  });
});
