import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { CIcon } from '../../shared/ui/index.ts';
import { fakeParamsStudio, studioError } from '../../testing/params-studio.ts';
import { cleanUp, mountReady, promptField, toastTexts, typePrompt } from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { LlmTask, PromptCorrection } from '@onart/contracts';
import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

const mounted = (studio: ParamsStudio = fakeParamsStudio()) => mountReady(studio);

describe('the prompt helper in the GPU queue', () => {
  const helperButton = (wrapper: VueWrapper) => wrapper.get('[data-testid="idea-write"]');
  const idleQueue = {
    paused: false,
    running: null,
    queued: 0,
    waitingGpu: 0,
    llm: [],
    loaded: [],
    warming: null,
    waitingModel: 0,
    spell: null,
    turns: [],
  };
  const taskOf = (id: string, state: LlmTask['state'], over: Partial<LlmTask> = {}): LlmTask => ({
    id: id as LlmTask['id'],
    kind: 'prompt',
    state,
    label: 'at night',
    author: 'user',
    createdAt: '2026-10-18T10:00:00.000Z',
    ...(state === 'waiting' ? {} : { startedAt: '2026-10-18T10:00:01.000Z' }),
    ...over,
  });
  /** A call that stays open until released, and the id the SPA gave it. */
  const open = (studio: ParamsStudio) => {
    const gate: { release: (answer: PromptCorrection) => void; fail: (error: Error) => void } = {
      release: () => undefined,
      fail: () => undefined,
    };
    studio.correction = () =>
      new Promise<PromptCorrection>((resolve, reject) => {
        gate.release = resolve;
        gate.fail = reject;
      });
    return gate;
  };

  it('is lit and still while its task waits for the GPU, and breathes while it writes', async () => {
    const { wrapper, studio, setQueue } = await mounted();
    open(studio);
    await typePrompt(wrapper, 'cat');
    await helperButton(wrapper).trigger('click');
    // not listed yet: it counts as running
    expect(helperButton(wrapper).attributes('aria-label')).toBe(
      w().web.widgets.cParamsPanel.helper.writes,
    );

    const taskId = studio.corrected[0]?.taskId ?? '';
    setQueue({ ...idleQueue, running: 'job_0000000001', llm: [taskOf(taskId, 'waiting')] });
    await flushPromises();
    const waiting = helperButton(wrapper);
    expect(waiting.attributes('aria-busy')).toBe('true');
    expect(waiting.attributes('aria-label')).toBe(w().web.widgets.cParamsPanel.helper.waitsGpu);
    expect(waiting.attributes('aria-disabled')).toBe('true');
    // a place in the line is seen: the queue's icon stands where the pencil was
    expect(waiting.findComponent(CIcon).props('name')).toBe('queue');

    setQueue({ ...idleQueue, llm: [taskOf(taskId, 'running')] });
    await flushPromises();
    expect(helperButton(wrapper).findComponent(CIcon).props('name')).toBe('prompt-write');
    expect(helperButton(wrapper).attributes('aria-label')).toBe(
      w().web.widgets.cParamsPanel.helper.writes,
    );
  });

  it('ignores another task of the queue: only its own id decides the look', async () => {
    const { wrapper, studio, setQueue } = await mounted();
    open(studio);
    await typePrompt(wrapper, 'cat');
    await helperButton(wrapper).trigger('click');
    setQueue({
      ...idleQueue,
      running: 'job_0000000001',
      llm: [taskOf('llm_zzzzzzzzzz', 'waiting', { author: 'agent' })],
    });
    await flushPromises();
    expect(helperButton(wrapper).attributes('aria-label')).toBe(
      w().web.widgets.cParamsPanel.helper.writes,
    );
  });

  it('applies nothing when the call is taken off the queue: the fields stay, a toast says so, no undo', async () => {
    const { wrapper, studio } = await mounted();
    const gate = open(studio);
    await typePrompt(wrapper, 'cat');
    await wrapper.get('.c-correction-row textarea').setValue('at night');
    await helperButton(wrapper).trigger('click');

    gate.fail(studioError('CANCELLED', 'The call was taken off the queue'));
    await flushPromises();

    expect(promptField(wrapper).value).toBe('cat');
    expect(wrapper.get<HTMLTextAreaElement>('.c-correction-row textarea').element.value).toBe(
      'at night',
    );
    expect(toastTexts()).toEqual([w().web.features.compose.helper.cancelled]);
    expect(document.body.querySelector('.c-toast__undo')).toBeNull();
    expect(wrapper.find('.c-correction-row .c-chip').exists()).toBe(false);
    expect(helperButton(wrapper).attributes('aria-busy')).toBeUndefined();
  });
});
