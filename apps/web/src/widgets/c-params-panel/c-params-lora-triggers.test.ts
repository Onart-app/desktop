import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, loraEntry, preset } from '../../testing/params-studio.ts';
import {
  closeMenu,
  menuShape,
  openBookmark,
  pressKeyOn,
  rowByLabel,
  rowByValue,
} from './preset-menu-harness.ts';
import {
  cleanUp,
  menuRows,
  mountReady,
  openLoraMenu,
  pickRow,
  promptField,
  typePrompt,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const BRAND = 'styles/brand.safetensors';
const INK = 'hf\\acme\\ink-wash\\ink.safetensors';
const SAVED = 'Minimal';

/** The bookmark's list of a studio with one saved prompt and the «brand» LoRA chosen: the saves, the styles, the LoRA's folder, the saved prompt. */
function listShape(): string[] {
  const presets = w().web.widgets.cParamsPanel.presets;
  return [
    presets.save(presets.noun.prompt),
    presets.saveInProject(presets.noun.prompt),
    '—',
    presets.styles,
    'brand',
    '—',
    SAVED,
  ];
}

/** A studio whose catalog has two LoRAs with words, one without, and (optionally) a saved prompt. */
function studioWith(withPreset = false): ParamsStudio {
  const studio = fakeParamsStudio();
  studio.loras = [
    loraEntry(BRAND, {
      label: 'brand',
      triggerWords: ['brndstyle', 'flat colors'],
      triggerSource: 'file',
    }),
    loraEntry(INK, { label: 'ink-wash', triggerWords: ['inkwash'], triggerSource: 'card' }),
    loraEntry('plain.safetensors', { label: 'plain' }),
  ];
  if (withPreset) {
    studio.presets.push(preset(1, 'prompt', SAVED, 'мінімалізм, чисті лінії'));
  }
  return studio;
}

/** Chooses LoRAs from the menu, in this order, and closes the menu. */
async function choose(wrapper: VueWrapper, ...labels: string[]): Promise<void> {
  await openLoraMenu(wrapper);
  await until(() => {
    expect(menuRows().length).toBeGreaterThan(1);
  });
  for (const label of labels) {
    await pickRow(label);
  }
  await closeMenu();
}

describe('trigger words in the bookmark menu', () => {
  it('enters a folder, shows a back row and the words, and comes back by the row or ←', async () => {
    const { wrapper } = await mountReady(studioWith(true));
    await choose(wrapper, 'brand');
    await openBookmark(wrapper);
    rowByLabel('brand')?.click();
    await until(() => {
      expect(menuShape()).toEqual(['brand', '—', 'brndstyle', 'flat colors']);
    });
    expect(rowByValue('folder-back')?.querySelector('.c-menu__slot svg')).not.toBeNull();
    await until(() => {
      expect(document.activeElement).toBe(rowByValue('folder-back'));
    });

    rowByValue('folder-back')?.click();
    await until(() => {
      expect(menuShape()).toEqual(listShape());
    });
    await until(() => {
      expect(document.activeElement).toBe(rowByLabel('brand'));
    });

    rowByLabel('brand')?.click();
    await until(() => {
      expect(rowByValue('folder-back')).toBeDefined();
    });
    pressKeyOn(rowByLabel('flat colors'), 'ArrowLeft');
    await until(() => {
      expect(menuShape()[0]).toBe(listShape()[0]);
    });
  });

  it('inserts a word at the caret with a comma, whole, and the menu closes', async () => {
    const { wrapper } = await mountReady(studioWith());
    await choose(wrapper, 'brand');
    await typePrompt(wrapper, 'cat on the roof');
    promptField(wrapper).setSelectionRange(3, 3);
    await openBookmark(wrapper);
    rowByLabel('brand')?.click();
    await until(() => {
      expect(rowByLabel('flat colors')).toBeDefined();
    });
    rowByLabel('flat colors')?.click();
    await flushPromises();
    expect(promptField(wrapper).value).toBe('cat, flat colors, on the roof');
    expect(menuRows()).toHaveLength(0);
  });

  it('shows the list again by itself when its LoRA leaves the draft', async () => {
    const { wrapper } = await mountReady(studioWith(true));
    await choose(wrapper, 'brand', 'ink-wash');
    await openBookmark(wrapper);
    rowByLabel('ink-wash')?.click();
    await until(() => {
      expect(menuShape()).toEqual(['ink-wash', '—', 'inkwash']);
    });
    // the chip under the cells carries the × of the LoRA
    await wrapper
      .findAll('.c-lora-row__chip')
      .find((chip) => chip.text().includes('ink-wash'))
      ?.get('.c-chip__remove')
      .trigger('click');
    await until(() => {
      expect(menuShape()).toEqual(listShape());
    });
  });
});
