import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { fakeParamsStudio, studioError } from '../../testing/params-studio.ts';
import {
  cellOf,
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
import type { PromptCorrection } from '@onart/contracts';
import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

/** The id the SPA gives the call's queue task. */
const TASK_ID: unknown = expect.stringMatching(/^llm_[0-9a-hjkmnp-tv-z]{10}$/);
/** The panel's project (the harness's scope): it goes with every call. */
const PROJECT_ID = 'prj_0000000001';
/** The model the panel holds: every helper call is written for it. */
const MODEL = 'qwen-image-2.1';

const mounted = (studio: ParamsStudio = fakeParamsStudio()) => mountReady(studio);

describe('the prompt helper row', () => {
  const helperInput = (wrapper: VueWrapper): HTMLTextAreaElement =>
    wrapper.get<HTMLTextAreaElement>('.c-correction-row textarea').element;
  const helperButton = (wrapper: VueWrapper) =>
    wrapper.get(
      '.c-correction-row [aria-label$="промт"], .c-correction-row [aria-label$="негатив"]',
    );
  const helperLabel = (wrapper: VueWrapper): string | undefined =>
    helperButton(wrapper).attributes('aria-label');
  const typeInstruction = (wrapper: VueWrapper, text: string) =>
    wrapper.get('.c-correction-row textarea').setValue(text);

  it('with nothing to write from, the square is refused and silent; Enter in the field says why, focuses it and does not call', async () => {
    const { wrapper, studio } = await mounted();
    expect(helperButton(wrapper).attributes('aria-disabled')).toBe('true');
    await helperButton(wrapper).trigger('click');
    await flushPromises();
    expect(toastTexts()).toEqual([]);
    await wrapper
      .get('.c-correction-row textarea')
      .trigger('keydown', { key: 'Enter', code: 'Enter' });
    await flushPromises();
    expect(toastTexts()).toEqual([w().web.features.compose.helper.nothingWritten]);
    expect(document.activeElement).toBe(helperInput(wrapper));
    expect(studio.corrected).toEqual([]);
  });

  it('create: sends the brief with an empty prompt, applies the answer', async () => {
    const { wrapper, studio } = await mounted();
    await typeInstruction(wrapper, 'a fox in snow');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(promptField(wrapper).value).toBe('a fox in snow (written)');
    });
    expect(studio.corrected).toEqual([
      {
        positive: '',
        instruction: 'a fox in snow',
        language: 'uk',
        taskId: TASK_ID,
        projectId: PROJECT_ID,
        model: MODEL,
      },
    ]);
    expect(helperInput(wrapper).value).toBe('');
    expect(toastTexts()).toEqual([]);
  });

  it('a run without a toast is a row of the history: undone it brings the prompt back, flipped again it brings the run back', async () => {
    const { wrapper } = await mounted();
    await typePrompt(wrapper, 'cat');
    await typeInstruction(wrapper, 'at night');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(promptField(wrapper).value).toBe('cat (better)');
    });
    expect(toastTexts()).toEqual([]);

    expect((await useActStore().flipLatest('undo')).kind).toBe('done');
    expect(promptField(wrapper).value).toBe('cat');
    expect((await useActStore().flipLatest('redo')).kind).toBe('done');
    expect(promptField(wrapper).value).toBe('cat (better)');
  });

  it('toasts the model’s note on what it did, and its «Скасувати» takes the answer back', async () => {
    const studio = fakeParamsStudio();
    studio.correction = (input) =>
      Promise.resolve({
        positive: `${input.instruction ?? ''} (written)`,
        note: 'Wrote: a fox in snow.',
      });
    const { wrapper } = await mounted(studio);
    await typeInstruction(wrapper, 'a fox in snow');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(toastTexts()).toEqual(['Wrote: a fox in snow.']);
    });
    expect(promptField(wrapper).value).toBe('a fox in snow (written)');

    undoLastToast();
    await flushPromises();
    expect(promptField(wrapper).value).toBe('');
    // the «Задум» the run used up comes back with the prompt
    expect(helperInput(wrapper).value).toBe('a fox in snow');
  });

  it('edit: sends the prompt and the change', async () => {
    const { wrapper, studio } = await mounted();
    await typePrompt(wrapper, 'cat');
    await typeInstruction(wrapper, 'at night');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(promptField(wrapper).value).toBe('cat (better)');
    });
    expect(studio.corrected).toEqual([
      {
        positive: 'cat',
        instruction: 'at night',
        language: 'uk',
        taskId: TASK_ID,
        projectId: PROJECT_ID,
        model: MODEL,
      },
    ]);
    expect(toastTexts()).toEqual([]);
  });

  it('improve: an empty instruction is not sent', async () => {
    const { wrapper, studio } = await mounted();
    await typePrompt(wrapper, 'cat');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(promptField(wrapper).value).toBe('cat (better)');
    });
    expect(studio.corrected).toEqual([
      { positive: 'cat', language: 'uk', taskId: TASK_ID, projectId: PROJECT_ID, model: MODEL },
    ]);
  });

  it('a closed negative is not sent and its stored text stays, even when the answer has one', async () => {
    const { wrapper, studio } = await mounted();
    await typePrompt(wrapper, 'cat');
    await toggleNegative(wrapper);
    await wrapper.get('textarea[placeholder="Що виключити"]').setValue('noise');
    await toggleNegative(wrapper);
    studio.correction = () => Promise.resolve({ positive: 'cat!', negative: 'not that' });
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(promptField(wrapper).value).toBe('cat!');
    });
    expect(studio.corrected).toEqual([
      { positive: 'cat', language: 'uk', taskId: TASK_ID, projectId: PROJECT_ID, model: MODEL },
    ]);
    await toggleNegative(wrapper);
    expect(negativeField(wrapper).value).toBe('noise');
  });

  it('an open empty negative is sent as an empty string and filled', async () => {
    const { wrapper, studio } = await mounted();
    await toggleNegative(wrapper);
    await typeInstruction(wrapper, 'fox');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(negativeField(wrapper).value).toBe('(negative)');
    });
    expect(studio.corrected).toEqual([
      {
        positive: '',
        negative: '',
        instruction: 'fox',
        language: 'uk',
        taskId: TASK_ID,
        projectId: PROJECT_ID,
        model: MODEL,
      },
    ]);
    expect(promptField(wrapper).value).toBe('fox (written)');
  });

  it('an open negative with text is edited; Ctrl+K runs it', async () => {
    const { wrapper, studio } = await mounted();
    await typePrompt(wrapper, 'cat');
    await toggleNegative(wrapper);
    await wrapper.get('textarea[placeholder="Що виключити"]').setValue('noise');
    await wrapper
      .get('textarea[placeholder="Опис кадру"]')
      .trigger('keydown', { code: 'KeyK', ctrlKey: true });
    await until(() => {
      expect(negativeField(wrapper).value).toBe('noise (negative)');
    });
    expect(promptField(wrapper).value).toBe('cat (better)');
    expect(studio.corrected[0]).toEqual({
      positive: 'cat',
      negative: 'noise',
      language: 'uk',
      taskId: TASK_ID,
      projectId: PROJECT_ID,
      model: MODEL,
    });
  });

  it('adds the change the code counted in the negative to the toast, or says it stayed', async () => {
    const studio = fakeParamsStudio();
    let negative = (sent: string): string => `${sent}, daytime`;
    studio.correction = (input) =>
      Promise.resolve({
        positive: 'a fox at night',
        negative: negative(input.negative ?? ''),
        note: 'Changed: night',
      });
    const { wrapper } = await mounted(studio);
    await typePrompt(wrapper, 'a fox');
    await toggleNegative(wrapper);
    await wrapper.get('textarea[placeholder="Що виключити"]').setValue('blurry, watermark');
    await typeInstruction(wrapper, 'night');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(toastTexts()).toEqual([
        `Changed: night. ${w().web.widgets.cParamsPanel.helper.negativeTail('+1')}`,
      ]);
    });
    expect(negativeField(wrapper).value).toBe('blurry, watermark, daytime');

    negative = (sent) => sent;
    await typeInstruction(wrapper, 'darker still');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(toastTexts().at(-1)).toBe(
        `Changed: night. ${w().web.widgets.cParamsPanel.helper.negativeSame}`,
      );
    });
  });

  it('Ctrl+K writes from the brief when the prompt is empty', async () => {
    const { wrapper, studio } = await mounted();
    await typeInstruction(wrapper, 'fox');
    await wrapper
      .get('textarea[placeholder="Опис кадру"]')
      .trigger('keydown', { code: 'KeyK', ctrlKey: true });
    await until(() => {
      expect(promptField(wrapper).value).toBe('fox (written)');
    });
    expect(studio.corrected[0]).toEqual({
      positive: '',
      instruction: 'fox',
      language: 'uk',
      taskId: TASK_ID,
      projectId: PROJECT_ID,
      model: MODEL,
    });
  });

  it('a model without a negative prompt never sends one', async () => {
    const studio = fakeParamsStudio();
    for (const model of studio.models.filter((one) => one.id === 'stub')) {
      model.supports.negative = false;
    }
    const { wrapper } = await mounted(studio);
    await toggleNegative(wrapper);
    await wrapper.get('textarea[placeholder="Що виключити"]').setValue('noise');
    await cellOf(wrapper, 'Модель').trigger('click');
    await pickRow('Stub (no GPU)');
    await typePrompt(wrapper, 'cat');
    expect(helperLabel(wrapper)).toBe(
      w().web.widgets.cParamsPanel.helper.doLabel({ create: false, negative: false, departed: '' }),
    );
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(studio.corrected).toHaveLength(1);
    });
    expect(studio.corrected[0]).toEqual({
      positive: 'cat',
      language: 'uk',
      taskId: TASK_ID,
      projectId: PROJECT_ID,
      model: 'stub',
    });
  });

  describe('while the call runs', () => {
    const slow = (studio: ParamsStudio) => {
      const gate: { release: (answer: PromptCorrection) => void } = { release: () => undefined };
      studio.correction = () =>
        new Promise<PromptCorrection>((resolve) => {
          gate.release = resolve;
        });
      return gate;
    };

    it('drops the answer when the prompt was edited meanwhile', async () => {
      const { wrapper, studio } = await mounted();
      const gate = slow(studio);
      await typePrompt(wrapper, 'cat');
      await helperButton(wrapper).trigger('click');
      expect(helperButton(wrapper).attributes('aria-busy')).toBe('true');
      await typePrompt(wrapper, 'cat on the roof');
      gate.release({ positive: 'another cat' });
      await flushPromises();
      expect(promptField(wrapper).value).toBe('cat on the roof');
      expect(toastTexts()).toEqual([w().web.features.compose.describe.textChanged]);
      expect(helperButton(wrapper).attributes('disabled')).toBeUndefined();
    });

    it('drops the answer when the sent negative was edited meanwhile', async () => {
      const { wrapper, studio } = await mounted();
      const gate = slow(studio);
      await typePrompt(wrapper, 'cat');
      await toggleNegative(wrapper);
      await helperButton(wrapper).trigger('click');
      await wrapper.get('textarea[placeholder="Що виключити"]').setValue('noise');
      gate.release({ positive: 'another cat', negative: 'silence' });
      await flushPromises();
      expect(promptField(wrapper).value).toBe('cat');
      expect(negativeField(wrapper).value).toBe('noise');
      expect(toastTexts()).toEqual([w().web.features.compose.describe.textChanged]);
    });

    it('keeps the instruction typed while the call ran, and clears the one that was sent', async () => {
      const { wrapper, studio } = await mounted();
      const gate = slow(studio);
      await typePrompt(wrapper, 'cat');
      await typeInstruction(wrapper, 'at night');
      await helperButton(wrapper).trigger('click');
      await typeInstruction(wrapper, 'with a hat');
      gate.release({ positive: 'cat at night' });
      await flushPromises();
      expect(promptField(wrapper).value).toBe('cat at night');
      expect(helperInput(wrapper).value).toBe('with a hat');
    });

    it('does not write a hidden negative when the model lost its negative meanwhile', async () => {
      const studio = fakeParamsStudio();
      for (const model of studio.models.filter((one) => one.id === 'stub')) {
        model.supports.negative = false;
      }
      const { wrapper } = await mounted(studio);
      const gate = slow(studio);
      await typePrompt(wrapper, 'cat');
      await toggleNegative(wrapper);
      await wrapper.get('textarea[placeholder="Що виключити"]').setValue('noise');
      await helperButton(wrapper).trigger('click');
      await cellOf(wrapper, 'Модель').trigger('click');
      await pickRow('Stub (no GPU)');
      await flushPromises();
      gate.release({ positive: 'cat!', negative: 'silence' });
      await flushPromises();
      expect(promptField(wrapper).value).toBe('cat!');
      expect(useDraftStore().negative).toBe('noise');
    });

    it('applies the prompt and leaves the negative alone when it was closed meanwhile', async () => {
      const { wrapper, studio } = await mounted();
      const gate = slow(studio);
      await typePrompt(wrapper, 'cat');
      await toggleNegative(wrapper);
      await wrapper.get('textarea[placeholder="Що виключити"]').setValue('noise');
      await helperButton(wrapper).trigger('click');
      await toggleNegative(wrapper);
      gate.release({ positive: 'another cat', negative: 'silence' });
      await flushPromises();
      expect(promptField(wrapper).value).toBe('another cat');
      expect(toastTexts()).toEqual([]);
      await toggleNegative(wrapper);
      expect(negativeField(wrapper).value).toBe('noise');
    });
  });

  it('shows an unanswering server as a short Ukrainian toast, not the server line, and leaves the text alone', async () => {
    const { wrapper, studio } = await mounted();
    studio.correction = () =>
      Promise.reject(
        studioError(
          'LLM_UNAVAILABLE',
          'The LLM server at http://127.0.0.1:9245/v1 did not answer within 60 s',
        ),
      );
    await typePrompt(wrapper, 'cat');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(toastTexts()).toEqual([w().web.features.compose.helper.unreachable]);
    });
    expect(promptField(wrapper).value).toBe('cat');
    expect(helperButton(wrapper).attributes('disabled')).toBeUndefined();
  });
});
