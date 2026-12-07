import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, preset } from '../../testing/params-studio.ts';
import { askItem, openBookmark, pressEscape, rowByValue } from './preset-menu-harness.ts';
import { cleanUp, menuRows, mountReady, toastTexts, typePrompt } from './test-harness.ts';
import { until } from '../../testing/until.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  cleanUp();
});

const TEXT = 'золотистий захід сонця над морем, кінематографічно';
const AUTO = 'золотистий захід сонця';

describe('the bookmark menu: Esc and the toast', () => {
  it('steps up one level on Esc in an item’s view and closes the menu only at the list; the back row has the back icon', async () => {
    const studio = fakeParamsStudio();
    studio.presets.push(preset(1, 'prompt', 'Мінімалізм', 'мінімалізм'));
    const { wrapper } = await mountReady(studio);
    await openBookmark(wrapper);
    await askItem('Мінімалізм');
    expect(rowByValue('back')?.querySelector('svg')).not.toBeNull();
    pressEscape();
    await until(() => {
      expect(rowByValue('back')).toBeUndefined();
    });
    expect(rowByValue('save')).toBeDefined();
    pressEscape();
    await until(() => {
      expect(menuRows()).toHaveLength(0);
    });
  });

  it('stays open when the undo of a toast is pressed', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mountReady(studio);
    const field = wrapper.get<HTMLTextAreaElement>('textarea[placeholder="Опис кадру"]');
    await typePrompt(wrapper, TEXT);
    await field.trigger('keydown', { code: 'KeyS', ctrlKey: true });
    await until(() => {
      expect(toastTexts()).toContain(
        w().web.widgets.cParamsPanel.presets.saved({
          noun: w().web.widgets.cParamsPanel.presets.toastNoun.prompt,
          name: AUTO,
        }),
      );
    });
    await openBookmark(wrapper);
    const undo = [...document.body.querySelectorAll<HTMLElement>('.c-toast__undo')].at(-1);
    undo?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await nextTick();
    expect(menuRows().length).toBeGreaterThan(0);
  });
});
