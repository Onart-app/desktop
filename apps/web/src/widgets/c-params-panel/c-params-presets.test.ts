import { PRESET_NAME_MAX } from '@onart/contracts';
import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, preset } from '../../testing/params-studio.ts';
import {
  closeMenu,
  menuShape,
  openBookmark,
  rowByLabel,
  rowByValue,
  savedLabels,
} from './preset-menu-harness.ts';
import {
  cleanUp,
  menuRows,
  mountReady,
  negativeField,
  promptField,
  toastTexts,
  toggleNegative,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  cleanUp();
});

const TEXT = 'золотистий захід сонця над морем, кінематографічно';
const AUTO = 'золотистий захід сонця';

/** The name input of the row being renamed. */
const nameInput = (): HTMLInputElement => {
  const input = document.body.querySelector<HTMLInputElement>('.c-menu .c-name-field__input');
  if (input === null) {
    throw new Error('no name field in the menu');
  }
  return input;
};

/** Types a name into the open name field. */
async function typeName(name: string): Promise<void> {
  const input = nameInput();
  input.value = name;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

const key = (target: Element, name: string): void => {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, code: name, bubbles: true, cancelable: true }),
  );
};

describe('the bookmark and its menu', () => {
  let studio: ParamsStudio;
  beforeEach(() => {
    studio = fakeParamsStudio();
    studio.presets.push(
      preset(1, 'prompt', 'Minimal', 'minimal, clean lines'),
      preset(2, 'prompt', 'Golden hour', 'golden hour'),
      preset(3, 'negative', 'Own', 'blurry'),
      { ...preset(4, 'negative', 'General', 'noise, artefacts'), builtin: true },
    );
  });

  it('saves from the row: the menu stays open, the new row opens its name selected; Enter keeps the typed name, once', async () => {
    const rename = vi.spyOn(studio.client.presets, 'rename');
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, TEXT);
    await openBookmark(wrapper);
    rowByValue('save')?.click();
    await until(() => {
      expect(document.body.querySelector('.c-menu .c-name-field__input')).not.toBeNull();
    });
    expect(studio.presets.filter((one) => one.kind === 'prompt').map((one) => one.name)).toEqual([
      'Minimal',
      'Golden hour',
      AUTO,
    ]);
    const input = nameInput();
    expect(input.value).toBe(AUTO);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, AUTO.length]);
    expect(document.activeElement).toBe(input);
    expect(input.maxLength).toBe(PRESET_NAME_MAX);

    await typeName('Sunset');
    key(input, 'Enter');
    await until(() => {
      expect(studio.presets.filter((one) => one.kind === 'prompt').map((one) => one.name)).toEqual([
        'Minimal',
        'Golden hour',
        'Sunset',
      ]);
    });
    expect(rename).toHaveBeenCalledTimes(1);
    await until(() => {
      expect(savedLabels()).toEqual(['Minimal', 'Golden hour', 'Sunset']);
    });
    // the menu is still there and the focus is on the renamed row
    await until(() => {
      expect(document.activeElement).toBe(rowByLabel('Sunset'));
    });
  });

  it('keeps the automatic name on Esc without asking the studio to rename, and the menu stays open', async () => {
    const rename = vi.spyOn(studio.client.presets, 'rename');
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, TEXT);
    await openBookmark(wrapper);
    rowByValue('save')?.click();
    await until(() => {
      expect(document.body.querySelector('.c-name-field__input')).not.toBeNull();
    });
    await typeName('Інше');
    key(nameInput(), 'Escape');
    await flushPromises();
    expect(rename).not.toHaveBeenCalled();
    expect(savedLabels().at(-1)).toBe(AUTO);
    expect(menuRows().length).toBeGreaterThan(0);
    expect(promptField(wrapper).value).toBe(TEXT);
  });

  it('refuses «Зберегти промт» over a text that is saved already: the row is disabled, a press adds nothing', async () => {
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, 'minimal, clean lines');
    await openBookmark(wrapper);
    expect(rowByValue('save')?.getAttribute('aria-disabled')).toBe('true');
    rowByValue('save')?.click();
    await flushPromises();
    expect(document.body.querySelector('.c-name-field__input')).toBeNull();
    expect(studio.presets.filter((one) => one.kind === 'prompt')).toHaveLength(2);
  });

  it('saves with Ctrl+S at once, the menu shut: the toast names the row and «Скасувати» takes it away', async () => {
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, TEXT);
    const field = wrapper.get<HTMLTextAreaElement>('textarea[placeholder="Опис кадру"]');
    field.element.focus();
    await field.trigger('keydown', { code: 'KeyS', ctrlKey: true });
    await until(() => {
      expect(studio.presets.filter((one) => one.kind === 'prompt')).toHaveLength(3);
    });
    await until(() => {
      expect(toastTexts()).toContain(
        w().web.widgets.cParamsPanel.presets.saved({
          noun: w().web.widgets.cParamsPanel.presets.toastNoun.prompt,
          name: AUTO,
        }),
      );
    });
    expect(menuRows()).toHaveLength(0);
    expect(document.activeElement).toBe(field.element);
    undoLastToast();
    await until(() => {
      expect(studio.presets.filter((one) => one.kind === 'prompt')).toHaveLength(2);
    });

    // the same text again is named, not added
    await field.trigger('keydown', { code: 'KeyS', ctrlKey: true });
    await until(() => {
      expect(studio.presets.filter((one) => one.kind === 'prompt')).toHaveLength(3);
    });
    await field.trigger('keydown', { code: 'KeyS', ctrlKey: true });
    await until(() => {
      expect(toastTexts()).toContain(w().web.widgets.cParamsPanel.presets.duplicate(AUTO));
    });
    expect(studio.presets.filter((one) => one.kind === 'prompt')).toHaveLength(3);
  });

  it('dims «Зберегти промт» in the anonymous session with its reason: a pressed row and Ctrl+S save nothing', async () => {
    const { wrapper } = await mountReady(studio, { anonymous: true });
    await typePrompt(wrapper, TEXT);
    await openBookmark(wrapper);
    expect(rowByValue('save')?.getAttribute('aria-disabled')).toBe('true');
    expect(rowByValue('save')?.textContent).toContain(
      w().web.widgets.cParamsPanel.presets.sessionSave,
    );
    rowByValue('save')?.click();
    await flushPromises();
    await closeMenu();

    const field = wrapper.get<HTMLTextAreaElement>('textarea[placeholder="Опис кадру"]');
    field.element.focus();
    await field.trigger('keydown', { code: 'KeyS', ctrlKey: true });
    await until(() => {
      expect(toastTexts()).toContain(w().web.widgets.cParamsPanel.presets.sessionSave);
    });
    expect(studio.presets.filter((one) => one.kind === 'prompt')).toHaveLength(2);
  });

  it('inserts a pressed row at the caret and closes; the key does the same', async () => {
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, 'cat on the roof');
    promptField(wrapper).setSelectionRange(3, 3);
    await openBookmark(wrapper);
    rowByLabel('Golden hour')?.click();
    await flushPromises();
    expect(promptField(wrapper).value).toBe('cat, golden hour, on the roof');
    expect(menuRows()).toHaveLength(0);

    await openBookmark(wrapper);
    const row = rowByLabel('Minimal');
    row?.focus();
    key(row as Element, 'Enter');
    await flushPromises();
    expect(promptField(wrapper).value).toContain('minimal, clean lines');
  });

  it('says negative for the negative bookmark: its own sets, built-in ones included', async () => {
    const { wrapper } = await mountReady(studio);
    await toggleNegative(wrapper);
    await openBookmark(wrapper, 'negative');
    const presets = w().web.widgets.cParamsPanel.presets;
    expect(menuShape()).toEqual([
      presets.save(presets.noun.negative),
      presets.saveInProject(presets.noun.negative),
      '—',
      'Own',
      'General',
      '—',
      presets.restore,
    ]);
    rowByLabel('Own')?.click();
    await flushPromises();
    expect(negativeField(wrapper).value).toBe('blurry');

    await wrapper.get('textarea[placeholder="Що виключити"]').setValue('blurry and noise');
    await openBookmark(wrapper, 'negative');
    rowByValue('save')?.click();
    await until(() => {
      expect(document.body.querySelector('.c-name-field__input')).not.toBeNull();
    });
    const saved = studio.presets.filter((one) => one.kind === 'negative').at(-1);
    expect(saved?.text).toBe('blurry and noise');
    expect(nameInput().value).toBe(saved?.name);
  });
});
