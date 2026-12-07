import { flushPromises } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, preset } from '../../testing/params-studio.ts';
import {
  askItem,
  closeMenu,
  menuShape,
  openBookmark,
  rowByLabel,
  rowByValue,
} from './preset-menu-harness.ts';
import {
  cleanUp,
  mountReady,
  negativeField,
  pickRow,
  promptField,
  toastTexts,
  toggleNegative,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  cleanUp();
});

const presets = () => w().web.widgets.cParamsPanel.presets;

/** Types into the negative field (it must be open). */
const typeNegative = (wrapper: VueWrapper, text: string): Promise<void> =>
  wrapper.get('textarea[placeholder="Що виключити"]').setValue(text);

const textsOf = (studio: ParamsStudio, kind: 'prompt' | 'negative'): string[] =>
  studio.presets.filter((one) => one.kind === kind).map((one) => one.text);

describe('«Зберегти промт» of a saved prompt’s own actions', () => {
  let studio: ParamsStudio;
  beforeEach(() => {
    studio = fakeParamsStudio();
    studio.presets.push(
      preset(1, 'prompt', 'Minimal', 'minimal, clean lines'),
      preset(2, 'prompt', 'Golden hour', 'golden hour'),
    );
  });

  it('is left out while the field is empty, and while it already holds the item’s text', async () => {
    const { wrapper } = await mountReady(studio);
    await openBookmark(wrapper);
    await askItem('Minimal');
    expect(menuShape()).not.toContain(presets().saveHere);
    await closeMenu();

    // the same text, in the spacing the field may have, is nothing to save
    await typePrompt(wrapper, '  golden hour \n');
    await openBookmark(wrapper);
    await askItem('Golden hour');
    expect(menuShape()).not.toContain(presets().saveHere);
  });

  it('writes the whole field into the item and keeps its name; «Скасувати» writes the old text back', async () => {
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, '  snow, forest, morning ');
    await openBookmark(wrapper);
    await askItem('Minimal');
    await pickRow(presets().saveHere);
    await until(() => {
      expect(textsOf(studio, 'prompt')).toEqual(['snow, forest, morning', 'golden hour']);
    });
    expect(studio.presets.map((one) => one.name)).toEqual(['Minimal', 'Golden hour']);
    await until(() => {
      expect(toastTexts()).toContain(
        presets().updated({ noun: presets().toastNoun.prompt, name: 'Minimal' }),
      );
    });
    // back in the list, the updated row's tooltip is the new text
    await until(() => {
      expect(rowByValue('back')).toBeUndefined();
    });
    rowByLabel('Minimal')?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await until(() => {
      expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain(
        'snow, forest, morning',
      );
    });
    // the field is not touched
    expect(promptField(wrapper).value).toBe('  snow, forest, morning ');

    undoLastToast();
    await until(() => {
      expect(textsOf(studio, 'prompt')).toEqual(['minimal, clean lines', 'golden hour']);
    });
    expect(studio.presets[0]?.name).toBe('Minimal');
  });

  it('says why «Скасувати» cannot write the old text back when another item took it meanwhile', async () => {
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, 'snow, forest');
    await openBookmark(wrapper);
    await askItem('Minimal');
    await pickRow(presets().saveHere);
    await until(() => {
      expect(textsOf(studio, 'prompt')[0]).toBe('snow, forest');
    });
    // meanwhile the other item takes the first one's old text
    const second = studio.presets[1];
    if (second === undefined) {
      throw new Error('no second preset');
    }
    await studio.client.presets.update({ id: second.id, text: 'minimal, clean lines' });

    undoLastToast();
    await until(() => {
      expect(toastTexts()).toContain(presets().notRestored('Golden hour'));
    });
    expect(textsOf(studio, 'prompt')).toEqual(['snow, forest', 'minimal, clean lines']);
  });

  it('refuses a text another item holds: no toast, nothing is written', async () => {
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, 'Golden  hour');
    await openBookmark(wrapper);
    await askItem('Minimal');
    await pickRow(presets().saveHere);
    await until(() => {
      expect(rowByValue('back')).toBeUndefined();
    });
    await flushPromises();
    // one feedback per event (ui-controls): the flash alone
    expect(toastTexts()).toEqual([]);
    expect(textsOf(studio, 'prompt')).toEqual(['minimal, clean lines', 'golden hour']);
  });
});

describe('«Зберегти негатив» of a negative set', () => {
  let studio: ParamsStudio;
  beforeEach(() => {
    studio = fakeParamsStudio();
    studio.presets.push(
      preset(3, 'negative', 'Own', 'blurry'),
      { ...preset(4, 'negative', 'General', 'noise, artefacts'), builtin: true },
      preset(5, 'negative', 'Hands', 'extra fingers'),
    );
  });

  const mountNegatives = async () => {
    const { wrapper } = await mountReady(studio);
    await toggleNegative(wrapper);
    await openBookmark(wrapper, 'negative');
    return wrapper;
  };

  it('is in the actions of a built-in set as in an own one', async () => {
    const wrapper = await mountNegatives();
    await closeMenu();
    await typeNegative(wrapper, 'fog');
    for (const name of ['General', 'Own']) {
      await openBookmark(wrapper, 'negative');
      await askItem(name);
      expect(menuShape(), name).toContain(presets().saveHere);
      await closeMenu();
    }
  });

  it('inserts into and replaces the negative field, with an undo for the replace', async () => {
    const wrapper = await mountNegatives();
    await askItem('Own');
    await pickRow('Вставити в негатив');
    expect(negativeField(wrapper).value).toBe('blurry');
    await openBookmark(wrapper, 'negative');
    await askItem('General');
    await pickRow('Замінити негатив');
    expect(negativeField(wrapper).value).toBe('noise, artefacts');
    expect(toastTexts()).toContain(w().web.features.compose.replaced('General'));
    undoLastToast();
    await until(() => {
      expect(negativeField(wrapper).value).toBe('blurry');
    });
  });

  it('writes the negative field into the set, says «Набір», and undoes it', async () => {
    const wrapper = await mountNegatives();
    await closeMenu();
    await typeNegative(wrapper, 'fog, noise');
    await openBookmark(wrapper, 'negative');
    await askItem('Own');
    await pickRow(presets().saveHere);
    await until(() => {
      expect(textsOf(studio, 'negative')).toEqual([
        'fog, noise',
        'noise, artefacts',
        'extra fingers',
      ]);
    });
    await until(() => {
      expect(toastTexts()).toContain(
        presets().updated({ noun: presets().toastNoun.negative, name: 'Own' }),
      );
    });
    expect(negativeField(wrapper).value).toBe('fog, noise');
    expect(studio.presets.find((one) => one.id === 'pre_0000000003')?.name).toBe('Own');

    undoLastToast();
    await until(() => {
      expect(textsOf(studio, 'negative')).toEqual(['blurry', 'noise, artefacts', 'extra fingers']);
    });
  });

  it('says a built-in set keeps its text, and writes nothing into it', async () => {
    const wrapper = await mountNegatives();
    await closeMenu();
    await typeNegative(wrapper, 'fog, noise');
    await openBookmark(wrapper, 'negative');
    await askItem('General');
    await pickRow(presets().saveHere);
    await until(() => {
      expect(toastTexts()).toContain(presets().builtinKept);
    });
    expect(textsOf(studio, 'negative')).toEqual(['blurry', 'noise, artefacts', 'extra fingers']);
  });

  it('refuses a text another set holds, even a built-in one', async () => {
    const wrapper = await mountNegatives();
    await closeMenu();
    await typeNegative(wrapper, 'NOISE, artefacts');
    await openBookmark(wrapper, 'negative');
    await askItem('Own');
    await pickRow(presets().saveHere);
    await until(() => {
      expect(rowByValue('back')).toBeUndefined();
    });
    await flushPromises();
    expect(toastTexts()).toEqual([]);
    expect(textsOf(studio, 'negative')).toEqual(['blurry', 'noise, artefacts', 'extra fingers']);
  });
});
