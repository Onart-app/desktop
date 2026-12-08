import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import {
  fakeParamsStudio,
  loraEntry,
  savedProfile,
  studioError,
} from '../../testing/params-studio.ts';
import {
  cellOf,
  cleanUp,
  dragEvent,
  menuRows,
  mountReady,
  openLoraMenu,
  nameInput,
  pickRow,
  pressGenerate,
  refLabels,
  toastTexts,
  typePrompt,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const mounted = (studio: ParamsStudio = fakeParamsStudio()) => mountReady(studio);

describe('files from the disk', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:preview');
  });

  const picture = (name: string, type = 'image/png'): File => new File(['x'], name, { type });

  it('uploads a dropped file as bytes and adds it as a reference with its own preview', async () => {
    const { wrapper, studio } = await mounted();
    window.dispatchEvent(dragEvent('dragenter', { files: [picture('a.png')] }));
    await nextTick();
    const file = picture('logo.png');
    // one file: the zone offers «База» and «Референс»; this one is a plain reference
    wrapper
      .get('[data-testid="drop-side-ref"]')
      .element.dispatchEvent(dragEvent('drop', { files: [file] }));
    await until(() => {
      expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.image(1)]);
    });
    expect(studio.uploaded).toEqual([{ projectId: 'prj_0000000001', file }]);
    expect(wrapper.get('.c-refs-zone .c-ref-circles__picture').attributes('src')).toBe(
      'blob:preview',
    );
  });

  it('uploads the file the dialog gave, whatever its path is (a browser never tells one)', async () => {
    const { wrapper, studio } = await mounted();
    const input = wrapper.get<HTMLInputElement>('input[type="file"]');
    const file = picture('logo.png');
    Object.defineProperty(input.element, 'files', { value: [file] });
    await input.trigger('change');
    await until(() => {
      expect(refLabels(wrapper)).toEqual([w().web.features.compose.chip.image(1)]);
    });
    expect(studio.uploaded.map((one) => one.file)).toEqual([file]);
  });

  it('does not send a type the studio keeps no frame of, and says why in one toast', async () => {
    const { wrapper, studio } = await mounted();
    const input = wrapper.get<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input.element, 'files', { value: [picture('a.heic', 'image/heic')] });
    await input.trigger('change');
    await flushPromises();
    expect(toastTexts()).toEqual([
      w().web.shared.lib.imageFiles.missNamed('a.heic', w().web.shared.lib.imageFiles.miss.format),
    ]);
    expect(studio.uploaded).toEqual([]);
    expect(refLabels(wrapper)).toEqual([]);
  });

  it('says why when the studio refuses the upload, by the reason it sends', async () => {
    const { wrapper, studio } = await mounted();
    (studio.client.assets as unknown as { upload: () => Promise<unknown> }).upload = () =>
      Promise.reject(
        Object.assign(studioError('INVALID_INPUT', 'The image could not be read'), {
          data: { reason: 'unreadable' },
        }),
      );
    const input = wrapper.get<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input.element, 'files', { value: [picture('broken.png')] });
    await input.trigger('change');
    await until(() => {
      expect(toastTexts()).toContain(
        w().web.shared.lib.imageFiles.missNamed(
          'broken.png',
          w().web.shared.lib.imageFiles.miss.unreadable,
        ),
      );
    });
    expect(refLabels(wrapper)).toEqual([]);
  });

  it('says it failed when the call itself failed', async () => {
    const { wrapper, studio } = await mounted();
    (studio.client.assets as unknown as { upload: () => Promise<unknown> }).upload = () =>
      Promise.reject(new Error('network'));
    const input = wrapper.get<HTMLInputElement>('input[type="file"]');
    Object.defineProperty(input.element, 'files', { value: [picture('a.png')] });
    await input.trigger('change');
    await until(() => {
      expect(toastTexts()).toContain(
        w().web.shared.lib.imageFiles.missNamed('a.png', w().common.couldNotLoad),
      );
    });
  });
});

describe('LoRA', () => {
  const withLoras = async () => {
    const studio = fakeParamsStudio();
    studio.loras = [
      loraEntry('styles/brand.safetensors'),
      loraEntry('soft.safetensors', { compatibility: 'unknown' }),
      loraEntry('other.safetensors', { compatibility: 'incompatible' }),
    ];
    return mounted(studio);
  };

  it('chooses several, shows a chip with the strength that the wheel and arrows change, and sends them', async () => {
    const { wrapper, studio } = await withLoras();
    await openLoraMenu(wrapper);
    await until(() => {
      expect(menuRows()).toHaveLength(4);
    });
    await pickRow('brand');
    await pickRow('soft');
    expect(menuRows()).toHaveLength(4);
    await until(() => {
      expect(wrapper.findAll('.c-lora-row__chip')).toHaveLength(2);
    });

    const chip = wrapper.findAll('.c-lora-row__chip')[0];
    expect(chip?.get('.c-chip__meta').text()).toBe('1,00');
    // the wheel over a chip that does not hold the focus is left to the panel to scroll
    await chip?.trigger('wheel', { deltaY: -100 });
    expect(chip?.get('.c-chip__meta').text()).toBe('1,00');
    chip?.get<HTMLElement>('.c-chip__body').element.focus();
    await chip?.trigger('wheel', { deltaY: -100 });
    await chip?.trigger('wheel', { deltaY: -100 });
    await chip?.get('.c-chip__body').trigger('keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    expect(chip?.get('.c-chip__meta').text()).toBe('1,05');

    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]?.loras).toEqual([
      { name: 'styles/brand.safetensors', strength: 1.05 },
      { name: 'soft.safetensors', strength: 1 },
    ]);

    await wrapper.findAll('.c-lora-row__chip .c-chip__remove')[0]?.trigger('click');
    expect(wrapper.findAll('.c-lora-row__chip')).toHaveLength(1);
    // the × is what the next request carries: the removed LoRA is gone from it
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]?.loras).toEqual([{ name: 'soft.safetensors', strength: 1 }]);
  });

  it('lists the files that fit first, each group by its label, the rest muted and still addable', async () => {
    const studio = fakeParamsStudio();
    studio.loras = [
      loraEntry('zebra.safetensors'),
      loraEntry('bee.safetensors', { compatibility: 'incompatible' }),
      loraEntry('ant.safetensors', { compatibility: 'unknown' }),
      loraEntry('apple.safetensors'),
    ];
    const { wrapper } = await mounted(studio);
    await openLoraMenu(wrapper);
    await until(() => {
      expect(menuRows().length).toBeGreaterThanOrEqual(4);
    });
    const rows = menuRows().slice(0, 4);
    expect(rows.map((row) => row.querySelector('.c-menu__label')?.textContent)).toEqual([
      'apple',
      'zebra',
      'ant',
      'bee',
    ]);
    expect(rows.map((row) => row.hasAttribute('data-muted'))).toEqual([false, false, true, true]);
    await pickRow('bee');
    await until(() => {
      expect(wrapper.findAll('.c-lora-row__chip')).toHaveLength(1);
    });
  });

  it('types the strength into the chip: a comma, kept as typed to 0,01, kept in the range', async () => {
    const { wrapper, studio } = await withLoras();
    await openLoraMenu(wrapper);
    await until(() => {
      expect(menuRows()).toHaveLength(4);
    });
    await pickRow('brand');
    await until(() => {
      expect(wrapper.findAll('.c-lora-row__chip')).toHaveLength(1);
    });
    const meta = (): string => wrapper.get('.c-lora-row__chip .c-chip__meta').text();
    const type = async (text: string): Promise<void> => {
      await wrapper.get('.c-lora-row__chip .c-chip__body').trigger('click');
      const input = wrapper.get('.c-lora-row__chip .c-chip__meta-input');
      await input.setValue(text);
      await input.trigger('keydown', { key: 'Enter', code: 'Enter' });
    };

    await type('0,77');
    expect(meta()).toBe('0,77');
    await type('9');
    expect(meta()).toBe('2,00');
    await type('abc');
    expect(meta()).toBe('2,00');

    await type('0,5');
    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]?.loras).toEqual([
      { name: 'styles/brand.safetensors', strength: 0.5 },
    ]);
  });

  it('applies the LoRAs of a saved profile and clears them with another model', async () => {
    const studio = fakeParamsStudio();
    studio.loras = [loraEntry('brand.safetensors')];
    studio.profiles.push(
      savedProfile(1, 'Brand', {
        steps: 25,
        cfg: 1,
        cfgWithNegative: 2.5,
        longSide: 1024,
        loras: [{ name: 'brand.safetensors', strength: 0.5 }],
      }),
    );
    const { wrapper } = await mounted(studio);
    await wrapper.get('[aria-label="Профілі"]').trigger('click');
    await pickRow('Brand');
    expect(wrapper.findAll('.c-lora-row__chip')).toHaveLength(1);
    expect(wrapper.get('.c-lora-row__chip .c-chip__meta').text()).toBe('0,50');
    expect(nameInput(wrapper).element.value).toBe('Brand');

    await cellOf(wrapper, 'Модель').trigger('click');
    await pickRow('Stub (no GPU)');
    expect(wrapper.findAll('.c-lora-row__chip')).toHaveLength(0);
  });
});
