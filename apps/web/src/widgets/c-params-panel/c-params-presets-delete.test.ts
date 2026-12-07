import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, preset } from '../../testing/params-studio.ts';
import {
  askItem,
  closeMenu,
  openBookmark,
  pressKeyOn,
  rowByLabel,
  rowByValue,
  savedLabels,
} from './preset-menu-harness.ts';
import {
  cleanUp,
  mountReady,
  pickRow,
  promptField,
  toastTexts,
  toggleNegative,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  cleanUp();
});

const promptNames = (studio: ParamsStudio): string[] =>
  studio.presets.filter((one) => one.kind === 'prompt').map((one) => one.name);

describe('deleting and renaming a saved prompt', () => {
  let studio: ParamsStudio;
  beforeEach(() => {
    studio = fakeParamsStudio();
    studio.presets.push(
      preset(1, 'prompt', 'Minimal', 'мінімалізм, чисті лінії'),
      preset(2, 'prompt', 'Golden hour', 'золота година'),
      {
        ...preset(3, 'negative', w().web.shared.lib.seedNames.negatives.general, 'шум'),
        builtin: true,
      },
    );
  });

  it('deletes from its actions with a toast and an undo that puts it back where it was', async () => {
    const { wrapper } = await mountReady(studio);
    await openBookmark(wrapper);
    await askItem('Minimal');
    await pickRow('Видалити');
    await until(() => {
      expect(promptNames(studio)).toEqual(['Golden hour']);
    });
    await until(() => {
      expect(toastTexts()).toContain(
        w().web.widgets.cParamsPanel.presets.deleted({
          noun: w().web.widgets.cParamsPanel.presets.toastNoun.prompt,
          name: 'Minimal',
        }),
      );
    });
    // the menu stays open on the list
    await until(() => {
      expect(savedLabels()).toEqual(['Golden hour']);
    });
    undoLastToast();
    // «Скасувати» puts the row back where it was: first, not last
    await until(() => {
      expect(promptNames(studio)).toEqual(['Minimal', 'Golden hour']);
    });
    await until(() => {
      expect(savedLabels()).toEqual(['Minimal', 'Golden hour']);
    });
    expect(promptField(wrapper).value).toBe('');
  });

  it('deletes with Del on a row, the focus goes to the next row, the previous one for the last, then to «Зберегти»', async () => {
    const { wrapper } = await mountReady(studio);
    await openBookmark(wrapper);
    pressKeyOn(rowByLabel('Minimal'), 'Delete');
    await until(() => {
      expect(promptNames(studio)).toEqual(['Golden hour']);
    });
    await until(() => {
      expect(document.activeElement).toBe(rowByLabel('Golden hour'));
    });

    pressKeyOn(rowByLabel('Golden hour'), 'Delete');
    await until(() => {
      expect(promptNames(studio)).toEqual([]);
    });
    await until(() => {
      expect(document.activeElement).toBe(rowByValue('save'));
    });
    // the empty list is the dimmed save row alone: no helper line
    expect(rowByValue('empty')).toBeUndefined();
    undoLastToast();
    await until(() => {
      expect(promptNames(studio)).toEqual(['Golden hour']);
    });
  });

  it('renames in place with F2 (Enter applies it) and with «Перейменувати»', async () => {
    const { wrapper } = await mountReady(studio);
    await openBookmark(wrapper);
    pressKeyOn(rowByLabel('Minimal'), 'F2');
    await until(() => {
      expect(document.body.querySelector('.c-menu .c-name-field__input')).not.toBeNull();
    });
    const input = document.body.querySelector<HTMLInputElement>('.c-name-field__input');
    expect(input?.value).toBe('Minimal');
    if (input === null) {
      throw new Error('no field');
    }
    input.value = 'Mini';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }),
    );
    await until(() => {
      expect(promptNames(studio)).toEqual(['Mini', 'Golden hour']);
    });
    await until(() => {
      expect(document.activeElement).toBe(rowByLabel('Mini'));
    });

    // from its actions: the list comes back with the field open
    await askItem('Golden hour');
    await pickRow('Перейменувати');
    await until(() => {
      expect(document.body.querySelector('.c-menu .c-name-field__input')).not.toBeNull();
    });
    expect(rowByValue('back')).toBeUndefined();
  });

  it('lets a built-in negative be renamed and deleted from the keys like his own, and «Повернути вбудовані» brings the originals back', async () => {
    const { wrapper } = await mountReady(studio);
    await toggleNegative(wrapper);
    await openBookmark(wrapper, 'negative');
    pressKeyOn(rowByLabel(w().web.shared.lib.seedNames.negatives.general), 'F2');
    await until(() => {
      expect(document.body.querySelector('.c-name-field__input')).not.toBeNull();
    });
    await closeMenu();

    await openBookmark(wrapper, 'negative');
    pressKeyOn(rowByLabel(w().web.shared.lib.seedNames.negatives.general), 'Delete');
    await until(() => {
      expect(studio.presets.map((one) => one.name)).not.toContain(
        w().web.shared.lib.seedNames.negatives.general,
      );
    });

    // the seven originals: the row is there, and its press writes them all back
    rowByValue('restore')?.click();
    await until(() => {
      expect(studio.presets.filter((one) => one.builtin).map((one) => one.name)).toEqual(
        expect.arrayContaining(Object.values(w().web.shared.lib.seedNames.negatives)),
      );
    });
    await openBookmark(wrapper, 'negative');
    expect(rowByValue('restore')).toBeUndefined();
  });
});
