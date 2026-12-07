import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, studioError } from '../../testing/params-studio.ts';
import {
  cleanUp,
  mountReady,
  promptField,
  toastTexts,
  typePrompt,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { PromptCorrection, PromptDescription } from '@onart/contracts';
import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

/** The id the SPA gives the call's queue task. */
const TASK_ID: unknown = expect.stringMatching(/^llm_[0-9a-hjkmnp-tv-z]{10}$/);
/** The project the panel works in: a describe call names it, so the studio picks that workspace's texts. */ const PROJECT: unknown =
  expect.any(String);

const mounted = (studio: ParamsStudio = fakeParamsStudio()) => mountReady(studio);

describe('«Промт із зображення»', () => {
  const FRAME = 'frm_0000000001' as const;
  const helperButton = (wrapper: VueWrapper) => wrapper.get('[data-testid="idea-write"]');
  const typeInstruction = (wrapper: VueWrapper, text: string) =>
    wrapper.get('.c-correction-row textarea').setValue(text);

  it('puts the described prompt into the field, toasts the note and takes it back on «Скасувати»', async () => {
    const { wrapper, studio, store } = await mounted();
    await typePrompt(wrapper, 'old prompt');

    store.emit({ kind: 'describe', id: FRAME });
    await until(() => {
      expect(promptField(wrapper).value).toBe(`description ${FRAME}`);
    });
    expect(studio.described).toEqual([
      {
        frameId: FRAME,
        language: 'uk',
        taskId: TASK_ID,
        model: 'qwen-image-2.1',
        projectId: PROJECT,
      },
    ]);
    expect(toastTexts()).toEqual(['Described: test.']);

    undoLastToast();
    await flushPromises();
    expect(promptField(wrapper).value).toBe('old prompt');
  });

  it('sends the draft’s model and LoRAs with the picture when it has LoRAs', async () => {
    const { wrapper, studio, store } = await mounted();
    const draft = useDraftStore();
    await typePrompt(wrapper, 'old prompt');
    draft.loras = [{ name: 'ink.safetensors', strength: 1 }];

    store.emit({ kind: 'describe', id: FRAME });
    await until(() => {
      expect(studio.described).toHaveLength(1);
    });
    expect(studio.described[0]).toEqual({
      frameId: FRAME,
      language: 'uk',
      taskId: TASK_ID,
      model: draft.modelId,
      projectId: PROJECT,
      loras: [{ name: 'ink.safetensors', strength: 1 }],
    });
    expect(draft.modelId).not.toBeNull();
  });

  it('shows ✦ busy while it runs, ignores a second press, and drops the answer when the prompt was edited', async () => {
    const { wrapper, studio, store } = await mounted();
    const gate: { release: (answer: PromptDescription) => void } = { release: () => undefined };
    studio.description = () =>
      new Promise<PromptDescription>((resolve) => {
        gate.release = resolve;
      });
    await typePrompt(wrapper, 'cat');

    store.emit({ kind: 'describe', id: FRAME });
    await flushPromises();
    expect(helperButton(wrapper).attributes('aria-busy')).toBe('true');
    expect(helperButton(wrapper).attributes('aria-label')).toBe(
      w().web.widgets.cParamsPanel.helper.reads,
    );
    expect(store.describing).toBe(FRAME);
    store.emit({ kind: 'describe', id: FRAME });
    await flushPromises();
    expect(studio.described).toHaveLength(1);
    expect(toastTexts()).toEqual([w().web.features.compose.helper.busy]);

    await typePrompt(wrapper, 'cat on the roof');
    gate.release({ positive: 'another cat', note: 'Described: cat.' });
    await flushPromises();
    expect(promptField(wrapper).value).toBe('cat on the roof');
    expect(toastTexts()).toContain(w().web.features.compose.describe.textChanged);
    expect(helperButton(wrapper).attributes('aria-busy')).toBeUndefined();
    expect(helperButton(wrapper).attributes('aria-label')).toBe(
      w().web.widgets.cParamsPanel.helper.doLabel({ create: false, negative: false, departed: '' }),
    );
    expect(store.describing).toBeNull();
  });

  it.each([
    ['NOT_FOUND', 'Кадр не знайдено'],
    ['LLM_UNAVAILABLE', 'Асистент не відповідає'],
    ['LLM_NO_VISION', 'Модель не бачить зображень'],
    ['LLM_BAD_OUTPUT', 'Відповідь асистента не вдалося прочитати'],
    ['INTERNAL', 'Промт із зображення не вдався'],
  ])('tells a %s failure in Ukrainian and keeps the prompt', async (code, text) => {
    const { wrapper, studio, store } = await mounted();
    studio.description = () => Promise.reject(studioError(code, 'English text of the studio'));
    await typePrompt(wrapper, 'cat');

    store.emit({ kind: 'describe', id: FRAME });
    await until(() => {
      expect(toastTexts()).toEqual([text]);
    });
    expect(promptField(wrapper).value).toBe('cat');
    expect(helperButton(wrapper).attributes('aria-busy')).toBeUndefined();
  });

  it.each([
    ['no-model', 'Немає моделі асистента'],
    ['failed', 'Модель не запустилася'],
    ['no-engine', 'Немає llama.cpp'],
  ])(
    "tells why the studio's own model cannot answer (%s) and offers the «Асистент» section",
    async (reason, text) => {
      const { wrapper, studio, store } = await mounted();
      studio.description = () =>
        Promise.reject(
          Object.assign(studioError('LLM_UNAVAILABLE', 'English text of the studio'), {
            data: { reason },
          }),
        );
      await typePrompt(wrapper, 'cat');

      store.emit({ kind: 'describe', id: FRAME });
      await until(() => {
        expect(toastTexts()).toEqual([text]);
      });
      expect(document.body.querySelector('.c-toast__undo')?.textContent.trim()).toBe(
        w().common.assistant,
      );
      expect(promptField(wrapper).value).toBe('cat');
    },
  );

  it('applies nothing when the call is taken off the queue: a toast, no undo, the field as it was', async () => {
    const { wrapper, studio, store } = await mounted();
    studio.description = () => Promise.reject(studioError('CANCELLED', 'taken off the queue'));
    await typePrompt(wrapper, 'cat');

    store.emit({ kind: 'describe', id: FRAME });
    await until(() => {
      expect(toastTexts()).toEqual([w().web.features.compose.helper.cancelled]);
    });
    expect(promptField(wrapper).value).toBe('cat');
    expect(document.body.querySelector('.c-toast__undo')).toBeNull();
    expect(wrapper.find('.c-correction-row .c-chip').exists()).toBe(false);
    expect(store.describing).toBeNull();
  });

  it('shares one busy flag with the prompt helper: neither starts while the other runs', async () => {
    const { wrapper, studio, store } = await mounted();
    const gate: { release: (answer: PromptCorrection) => void } = { release: () => undefined };
    studio.correction = () =>
      new Promise<PromptCorrection>((resolve) => {
        gate.release = resolve;
      });
    await typePrompt(wrapper, 'cat');
    await typeInstruction(wrapper, 'вночі');
    await helperButton(wrapper).trigger('click');
    await flushPromises();

    // a frame is not read while ✦ is working
    store.emit({ kind: 'describe', id: FRAME });
    await flushPromises();
    expect(studio.described).toEqual([]);
    expect(toastTexts()).toEqual([w().web.features.compose.helper.busy]);
    expect(store.describing).toBeNull();

    gate.release({ positive: 'cat at night' });
    await flushPromises();
    expect(promptField(wrapper).value).toBe('cat at night');

    // and ✦ is disabled (and its call refused) while a frame is read
    const reading: { release: (answer: PromptDescription) => void } = {
      release: () => undefined,
    };
    studio.description = () =>
      new Promise<PromptDescription>((resolve) => {
        reading.release = resolve;
      });
    store.emit({ kind: 'describe', id: FRAME });
    await flushPromises();
    expect(helperButton(wrapper).attributes('aria-disabled')).toBe('true');
    await helperButton(wrapper).trigger('click');
    expect(studio.corrected).toHaveLength(1);
    expect(toastTexts()).toContain(w().web.features.compose.helper.busy);
    reading.release({ positive: 'лис' });
    await flushPromises();
  });
});
