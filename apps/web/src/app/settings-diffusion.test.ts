import { describe, expect, it } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { until } from '../testing/until.ts';
import { bulkEntries, demoCatalog } from '../testing/diffusion-catalog.ts';
import { fakeDiffusionStudio } from '../testing/diffusion-fixtures.ts';
import { openDiffusion, rowsAre, useDiffusionHarness } from './diffusion-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, pickLocalType, stubObserver } from './settings-harness.ts';

import type { HardwareSummary } from '@onart/contracts';

useDiffusionHarness();

/** The rows of the demo catalog on a 12 GB card, in the popular order, with the default memory select (red ones hidden). */
const DEFAULT_ROWS = ['flux-schnell', 'z-image-turbo', 'sd3.5-large', 'anima', 'qwen-image-2.1'];

const lastCall = (studio: ReturnType<typeof fakeDiffusionStudio>) => studio.catalogCalls.at(-1);

/** The counts the popover asked for: the head's provider choice asks for its own beside them, whenever the list is drawn. */
const popoverCounts = (studio: ReturnType<typeof fakeDiffusionStudio>) =>
  studio.facetCalls.filter((call) => call.field !== 'provider');

describe('the «Моделі зображень» catalog: sort, search and filters', () => {
  it('asks for the counts with the list, and a pick of «Лише VRAM» asks for that filter at once', async () => {
    const studio = fakeDiffusionStudio();
    await openDiffusion(studio);
    await rowsAre(DEFAULT_ROWS);
    // the head needs them to know whether a field offers a choice at all, so they come before the popover opens
    await until(() => {
      expect(popoverCounts(studio)).toHaveLength(1);
    });
    click(onPage('[data-testid="catalog-filter"]'));
    await until(() => {
      expect(find('[data-testid="filter-value-vram"]')).not.toBeNull();
    });
    expect(popoverCounts(studio)[0]).toMatchObject({ filters: {}, narrow: '' });
    click(onPage('[data-testid="filter-value-vram"]'));
    await until(() => {
      expect(lastCall(studio)?.filters).toEqual({ memory: 'vram' });
    });
    // the next ask for the counts carries the filter
    await until(() => {
      expect(popoverCounts(studio).at(-1)?.filters).toEqual({ memory: 'vram' });
    });
  });

  it('takes makers and a memory from the popover (OR inside a field, AND across), and «Скинути» puts them back at how the catalog opens', async () => {
    const studio = fakeDiffusionStudio();
    await openDiffusion(studio);
    await rowsAre(DEFAULT_ROWS);
    click(onPage('[data-testid="catalog-filter"]'));
    await until(() => {
      expect(find('[data-testid="filter-field-maker"]')).not.toBeNull();
    });
    click(onPage('[data-testid="filter-field-maker"]'));
    await until(() => {
      expect(find('[data-testid="filter-value-Qwen"]')).not.toBeNull();
    });
    click(onPage('[data-testid="filter-value-Qwen"]'));
    await until(() => {
      expect(lastCall(studio)?.filters).toEqual({ maker: ['Qwen'] });
    });
    click(onPage('[data-testid="filter-value-Tongyi-MAI"]'));
    await until(() => {
      expect(lastCall(studio)?.filters).toEqual({ maker: ['Qwen', 'Tongyi-MAI'] });
    });
    // one tag is no «Скинути»; a second changed field brings it
    expect(find('[data-testid="catalog-reset"]')).toBeNull();
    click(onPage('[data-testid="filter-field-memory"]'));
    await until(() => {
      expect(find('[data-testid="filter-value-all"]')).not.toBeNull();
    });
    click(onPage('[data-testid="filter-value-all"]'));
    await until(() => {
      expect(lastCall(studio)?.filters).toEqual({ maker: ['Qwen', 'Tongyi-MAI'], memory: 'all' });
    });
    click(onPage('[data-testid="catalog-reset"]'));
    // back at how the catalog opens: no tags, and the list is the one it opened with
    await until(() => {
      expect(find('[data-testid="catalog-tags"]')).toBeNull();
    });
    await rowsAre(DEFAULT_ROWS);
  });

  it('remembers the filters for the next visit in onart.diffusion.filters', async () => {
    const studio = fakeDiffusionStudio();
    localStorage.setItem(
      'onart.diffusion.filters',
      JSON.stringify({ memory: 'vram', colour: ['red'] }),
    );
    await openDiffusion(studio);
    // the id the catalog does not know was dropped on read
    await until(() => {
      expect(lastCall(studio)?.filters).toEqual({ memory: 'vram' });
    });
    click(onPage('[data-testid="catalog-tag-memory"] button'));
    // the × puts the memory back at its default: nothing left to remember
    await until(() => {
      expect(localStorage.getItem('onart.diffusion.filters')).toBeNull();
    });
  });
});

describe('the «Моделі зображень» catalog in pages', () => {
  it('asks for the next page as the end marker nears, from where the last one stopped', async () => {
    const studio = fakeDiffusionStudio();
    studio.catalog = { ...demoCatalog(), entries: bulkEntries(120) };
    const watching = stubObserver();
    await openDiffusion(studio);
    await until(() => {
      expect(find('[data-testid="diffusion-end"]')).not.toBeNull();
    });
    watching.reach();
    await until(() => {
      expect(studio.catalogCalls.at(-1)?.cursor).toBe(50);
    });
    await until(() => {
      expect(document.querySelectorAll('[data-diffusion-row]')).toHaveLength(100);
    });
    watching.reach();
    await until(() => {
      expect(studio.catalogCalls.at(-1)?.cursor).toBe(100);
    });
  });
});

describe('the «Лише встановлені» toggle', () => {
  const toggle = (): HTMLElement => onPage('[data-testid="catalog-installed"]');

  it('ends the head’s row, narrows the same list to the models with files on disk, and is pressed while it works', async () => {
    const studio = fakeDiffusionStudio();
    await openDiffusion(studio);
    await rowsAre(DEFAULT_ROWS);
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(toggle().getAttribute('aria-label')).toBe(w().web.shared.ui.catalogHead.installedOnly);
    click(toggle());
    // Z-Image-Turbo is the model on disk in this studio
    await until(() => {
      expect(lastCall(studio)).toMatchObject({ installed: true });
    });
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    click(toggle());
    await until(() => {
      expect(toggle().getAttribute('aria-pressed')).toBe('false');
    });
  });
});

describe('the type select of «Локальні моделі»', () => {
  it('starts the head of the image models, and a pick shows that type’s catalog under a head that starts with the same select', async () => {
    await openDiffusion(fakeDiffusionStudio());
    await rowsAre(DEFAULT_ROWS);
    expect(onPage('[data-testid="local-type"]').textContent).toContain(
      w().common.sectionImageModels,
    );
    await pickLocalType('LoRA');
    await until(() => {
      expect(find('[data-testid="settings-loras"]')).not.toBeNull();
      expect(onPage('[data-testid="local-type"]').textContent).toContain('LoRA');
    });
    expect(find('[data-testid="settings-models"]')).toBeNull();
  });

  it('a helper kind opens the helper catalog at that kind', async () => {
    await openDiffusion(fakeDiffusionStudio());
    await rowsAre(DEFAULT_ROWS);
    await pickLocalType('Вирізка фону');
    await until(() => {
      expect(find('[data-testid="settings-helpers"]')).not.toBeNull();
      expect(onPage('[data-testid="local-type"]').textContent).toContain(w().common.cutout);
    });
  });
});

describe('the «Моделі зображень» head’s folder button', () => {
  it('ends the head, is no server button, and opens a menu of the two folders a model file is dropped into', async () => {
    await openDiffusion(fakeDiffusionStudio());
    await rowsAre(DEFAULT_ROWS);
    const button = onPage('[data-testid="catalog-action"]');
    expect(button.getAttribute('aria-label')).toBe(w().common.openFolder);
    click(button);
    await until(() => {
      expect(document.body.textContent).toContain(
        w().web.widgets.cSettingsModels.dropDiffusionOnly,
      );
    });
  });
});

describe('the «Моделі зображень» catalog: what this PC runs', () => {
  const noteWith = async (hardware: HardwareSummary | undefined) => {
    const studio = fakeDiffusionStudio();
    studio.gallery.studio.status = { ...studio.gallery.studio.status, hardware };
    await openDiffusion(studio);
    await rowsAre(DEFAULT_ROWS);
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

  it('says a PC without a usable card does not generate locally and offers the server', async () => {
    const note = await noteWith(card({ tier: 'none', build: 'cpu', budgetMb: null, device: null }));
    expect(note?.textContent).toContain(w().web.entities.environment.hardware.titleNone);
    expect(note?.querySelector('[data-testid="env-connect-server"]')).not.toBeNull();
  });
});
