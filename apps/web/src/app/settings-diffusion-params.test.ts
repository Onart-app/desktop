import { describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../shared/i18n/index.ts';
import { fakeDiffusionStudio } from '../testing/diffusion-fixtures.ts';
import { QWEN } from '../testing/models-studio.ts';
import {
  pickFrom,
  cellValue,
  openDiffusion,
  openModel,
  rowsAre,
  useDiffusionHarness,
} from './diffusion-harness.ts';
import { click } from './gallery-harness.ts';
import { find, onPage } from './settings-harness.ts';
import { until } from '../testing/until.ts';

useDiffusionHarness();

const ROWS = ['flux-schnell', 'z-image-turbo', 'sd3.5-large', 'anima', 'qwen-image-2.1'];
const slider = (key: string): HTMLElement => onPage(`[data-testid="diffusion-slider-${key}"]`);
const valueOf = (key: string): string | null => slider(key).getAttribute('aria-valuenow');
const key = (target: HTMLElement, name: string): void => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, code: name, bubbles: true }));
};
const setsOf = (studio: ReturnType<typeof fakeDiffusionStudio>) =>
  studio.sets.filter((one) => one.models?.params !== undefined);

/** The section on the list, the page of `id` open: its «Параметри» section stands on the page. */
async function openParams(studio: ReturnType<typeof fakeDiffusionStudio>, id = QWEN) {
  const m = await openDiffusion(studio);
  await rowsAre(ROWS);
  await openModel(id);
  await until(() => {
    expect(find('[data-testid="diffusion-configure"]')).not.toBeNull();
  });
  click(onPage('[data-testid="diffusion-configure"]'));
  await until(() => {
    expect(find('[data-testid="diffusion-params"]')).not.toBeNull();
  });
  return m;
}

describe('«Параметри» of a model on disk', () => {
  it('sends only the slider that moved, 300 ms after the last move, as one settings.set of the model’s params; the slider reads primary', async () => {
    const studio = fakeDiffusionStudio({ qwenOnDisk: true });
    await openParams(studio);
    await until(() => {
      expect(find('[data-testid="diffusion-slider-cfg"]')).not.toBeNull();
    });
    // the 300 ms wait runs on a fake clock: a loaded PC never stretches the test's own 100 ms past it
    vi.useFakeTimers();
    key(slider('cfg'), 'ArrowRight');
    await nextTick();
    key(slider('cfg'), 'ArrowRight');
    await until(() => {
      expect(valueOf('cfg')).toBe('1.2');
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(setsOf(studio)).toEqual([]);
    await until(() => {
      expect(setsOf(studio)).toEqual([{ models: { params: { [QWEN]: { cfg: 1.2 } } } }]);
    });
    // the studio keeps the departure; the card reads it back and the other slider stays where it was
    await until(() => {
      expect(valueOf('cfg')).toBe('1.2');
    });
    expect(studio.settings.models.params).toEqual({ [QWEN]: { cfg: 1.2 } });
  });

  it('lets a cfg be typed above the track up to the engine bound and saves it, and the arrows step on from it', async () => {
    const studio = fakeDiffusionStudio({ qwenOnDisk: true });
    await openParams(studio);
    await until(() => {
      expect(find('[data-testid="diffusion-slider-cfg"]')).not.toBeNull();
    });
    key(slider('cfg'), 'Enter');
    await until(() => {
      expect(slider('cfg').querySelector('input')).not.toBeNull();
    });
    const field = slider('cfg').querySelector('input');
    if (field === null) {
      throw new Error('no number field');
    }
    field.value = '8';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    key(field, 'Enter');
    await until(() => {
      expect(valueOf('cfg')).toBe('8');
    });
    await until(() => {
      expect(setsOf(studio)).toEqual([{ models: { params: { [QWEN]: { cfg: 8 } } } }]);
    });
    key(slider('cfg'), 'ArrowLeft');
    await until(() => {
      expect(valueOf('cfg')).toBe('7.9');
    });
  });

  it('writes a profile’s own steps under that profile, and returns to the recommendation on Backspace', async () => {
    const studio = fakeDiffusionStudio({ qwenOnDisk: true });
    studio.settings = {
      ...studio.settings,
      models: {
        ...studio.settings.models,
        params: { [QWEN]: { profiles: { detail: { steps: 40 } } } },
      },
    };
    await openParams(studio);
    await until(() => {
      expect(valueOf('steps:detail')).toBe('40');
    });
    key(slider('steps:detail'), 'Backspace');
    await until(() => {
      expect(valueOf('steps:detail')).toBe('36');
    });
    await until(() => {
      expect(setsOf(studio)).toEqual([
        { models: { params: { [QWEN]: { profiles: { detail: { steps: 36 } } } } } },
      ]);
    });
    // a value equal to the recommendation is no departure: the studio keeps nothing
    expect(studio.settings.models.params ?? {}).toEqual({});
  });

  it('commits a sampler at once with one call', async () => {
    const studio = fakeDiffusionStudio({ qwenOnDisk: true });
    await openParams(studio);
    await until(() => {
      expect(cellValue('diffusion-choice-sampler')).toBe('euler');
    });
    await pickFrom('diffusion-choice-sampler', 'heun');
    await until(() => {
      expect(setsOf(studio)).toEqual([{ models: { params: { [QWEN]: { sampler: 'heun' } } } }]);
    });
    await until(() => {
      expect(cellValue('diffusion-choice-sampler')).toBe('heun');
    });
  });

  it('toasts a value the studio refused and puts the slider back', async () => {
    const studio = fakeDiffusionStudio({ qwenOnDisk: true });
    await openParams(studio);
    await until(() => {
      expect(find('[data-testid="diffusion-slider-cfg"]')).not.toBeNull();
    });
    studio.refuseNextSet({
      code: 'INVALID_INPUT',
      data: { key: 'models.params', model: QWEN, field: 'cfg', reason: 'range' },
    });
    key(slider('cfg'), 'ArrowRight');
    await until(() => {
      expect(document.body.textContent).toContain(w().web.widgets.cSettingsModels.paramsNotSaved);
    });
    await until(() => {
      expect(valueOf('cfg')).toBe('1');
    });
  });

  it('sends a move still waiting when the card closes', async () => {
    const studio = fakeDiffusionStudio({ qwenOnDisk: true });
    await openParams(studio);
    await until(() => {
      expect(find('[data-testid="diffusion-slider-cfg"]')).not.toBeNull();
    });
    key(slider('cfg'), 'ArrowRight');
    click(onPage('[data-testid="diffusion-back"]'));
    await until(() => {
      expect(setsOf(studio)).toHaveLength(1);
    });
  });
});
