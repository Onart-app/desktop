import { describe, expect, it, vi } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { QWEN } from '../testing/models-studio.ts';
import { FLUX, fakeDiffusionStudio } from '../testing/diffusion-fixtures.ts';
import {
  openCard,
  openDiffusion,
  openModel,
  rowsAre,
  useDiffusionHarness,
} from './diffusion-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { pastSettle } from '../testing/settle.ts';
import { until } from '../testing/until.ts';

useDiffusionHarness();

const ROWS = ['flux-schnell', 'z-image-turbo', 'sd3.5-large', 'anima', 'qwen-image-2.1'];
const CARD = '[data-testid="diffusion-detail"]';
const escape = (target: Element): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    code: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
};

async function openFlux() {
  const studio = fakeDiffusionStudio();
  await openDiffusion(studio);
  await rowsAre(ROWS);
  await openModel(FLUX);
  await until(() => {
    expect(find('[data-testid="diffusion-files"]')).not.toBeNull();
  });
  return studio;
}

describe('a catalog model’s card', () => {
  it('comes back with ← and with Esc, to the same list and the focus on the row', async () => {
    await openFlux();
    click(onPage('[data-testid="diffusion-back"]'));
    await until(() => {
      expect(openCard()).toBe('');
    });
    await rowsAre(ROWS);
    expect(document.activeElement).toBe(onPage(`[data-diffusion-row="${FLUX}"]`));
    await openModel(FLUX);
    escape(onPage(CARD));
    await until(() => {
      expect(openCard()).toBe('');
    });
    // the window stays: Esc closed the card, not the modal
    expect(find('[data-settings-modal]')).not.toBeNull();
  });
});

describe('the card’s «Файли»', () => {
  it('marks every variant row by how the model fits with it, and a press on a row is one settings.set that moves the catalog', async () => {
    const studio = await openFlux();
    const row = (variant: string): HTMLElement =>
      onPage(`[data-testid="diffusion-card-file-${FLUX}/diffusion/${variant}"]`);
    expect(
      ['fp8', 'bf16'].map((variant) =>
        row(variant).querySelector('.c-fit-mark')?.getAttribute('data-tone'),
      ),
    ).toEqual(['full', 'partial']);
    expect(row('fp8').getAttribute('aria-checked')).toBe('true');
    click(row('bf16'));
    await until(() => {
      expect(studio.sets).toEqual([{ models: { variants: { [FLUX]: { diffusion: 'bf16' } } } }]);
    });
    // `settings.changed` makes the catalog read again: the set is the BF16 one now (23,8 + 0,3GB)
    click(onPage('[data-testid="diffusion-back"]'));
    await until(() => {
      expect(
        onPage(
          `[data-testid="diffusion-row-${FLUX}"] [data-testid="diffusion-download"]`,
        ).textContent.trim(),
      ).toBe('24,1GB');
    });
  });

  it('stops one file with the × of its row, and the model’s others keep their turn', async () => {
    const studio = await openFlux();
    click(onPage('[data-testid="diffusion-install"]'));
    await until(() => {
      expect(find('[data-testid="diffusion-card-file-cancel"]')).not.toBeNull();
    });
    pastSettle();
    click(onPage('[data-testid="diffusion-card-file-cancel"]'));
    await until(() => {
      expect(studio.cancelInputs).toEqual([
        { file: { target: FLUX, role: 'diffusion', variant: 'fp8' } },
      ]);
    });
  });

  it('queues one file from its own slot, and no more', async () => {
    const studio = await openFlux();
    click(onPage('[data-testid="diffusion-card-file-download"]'));
    await until(() => {
      expect(studio.downloads).toEqual([
        { files: [{ target: FLUX, role: 'diffusion', variant: 'fp8' }] },
      ]);
    });
  });
});

describe('the page’s own buttons', () => {
  it('offers «Встановити» for a model that is not here, which queues the model’s chosen files and nothing else in the head', async () => {
    const studio = await openFlux();
    expect(find('[data-testid="diffusion-params"]')).toBeNull();
    expect(onPage('[data-testid="diffusion-install"]').textContent.trim()).toBe(w().common.install);
    click(onPage('[data-testid="diffusion-install"]'));
    await until(() => {
      expect(studio.downloads).toContainEqual({ targets: [FLUX] });
    });
  });

  it('counts a model as installed only when its chosen variant is on disk: with another variant picked it offers «Встановити» again, and the catalog keeps it out of «Лише встановлені»', async () => {
    const studio = fakeDiffusionStudio({ qwenOnDisk: true });
    await openDiffusion(studio);
    await rowsAre(ROWS);
    await openModel(QWEN);
    await until(() => {
      expect(find('[data-testid="diffusion-configure"]')).not.toBeNull();
    });
    expect(find('[data-testid="diffusion-install"]')).toBeNull();
    // BF16 of the diffusion model is not on disk (INT8 is): picking it makes the set partial
    click(onPage(`[data-testid="diffusion-card-file-${QWEN}/diffusion/bf16"]`));
    await until(() => {
      expect(find('[data-testid="diffusion-install"]')).not.toBeNull();
    });
    expect(find('[data-testid="diffusion-configure"]')).toBeNull();
    // the row ignores a press for a moment after its state changes (a double-click must not undo itself): the clock moves past it
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + 1000);
      click(onPage('[data-testid="diffusion-install"]'));
      await until(() => {
        expect(studio.downloads).toContainEqual({ targets: [QWEN] });
      });
    } finally {
      vi.useRealTimers();
    }
    // the list: the model is still there with its download, and the narrowing toggle leaves it out
    click(onPage('[data-testid="diffusion-back"]'));
    await rowsAre(ROWS);
    click(onPage('[data-testid="catalog-installed"]'));
    await until(() => {
      expect(find(`[data-testid="diffusion-row-${QWEN}"]`)).toBeNull();
    });
  });

  it('offers «Налаштувати» on the page of a model whole on disk, which opens «Параметри»; Esc leaves the sub-page, then the page for the list', async () => {
    const studio = fakeDiffusionStudio({ qwenOnDisk: true });
    await openDiffusion(studio);
    await rowsAre(ROWS);
    await openModel(QWEN);
    await until(() => {
      expect(find('[data-testid="diffusion-configure"]')).not.toBeNull();
    });
    expect(find('[data-testid="diffusion-params"]')).toBeNull();
    expect(find('[data-testid="diffusion-install"]')).toBeNull();
    click(onPage('[data-testid="diffusion-configure"]'));
    await until(() => {
      expect(find('[data-testid="diffusion-params"]')).not.toBeNull();
    });
    expect(openCard()).toBe(QWEN);
    expect(escape(onPage(CARD)).defaultPrevented).toBe(true);
    await until(() => {
      expect(find('[data-testid="diffusion-params"]')).toBeNull();
    });
    expect(openCard()).toBe(QWEN);
    expect(escape(onPage(CARD)).defaultPrevented).toBe(true);
    await until(() => {
      expect(openCard()).toBe('');
    });
  });
});
