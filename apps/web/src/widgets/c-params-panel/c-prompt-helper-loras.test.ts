import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { cleanUp, mountReady, typePrompt } from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

/** The id the SPA gives the call's queue task. */
const TASK_ID: unknown = expect.stringMatching(/^llm_[0-9a-hjkmnp-tv-z]{10}$/);

const mounted = () => mountReady(fakeParamsStudio());

describe('the prompt helper and the draft’s LoRAs', () => {
  const helperButton = (wrapper: VueWrapper) =>
    wrapper.get(
      '.c-correction-row [aria-label$="промт"], .c-correction-row [aria-label$="негатив"]',
    );

  it('sends the draft’s model and LoRAs with the call, and nothing of them when it has none', async () => {
    const { wrapper, studio } = await mounted();
    const draft = useDraftStore();
    await typePrompt(wrapper, 'cat');
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(studio.corrected).toHaveLength(1);
    });
    // the panel's model goes with every call, the LoRAs only when the draft has any
    expect(studio.corrected[0]).toEqual({
      positive: 'cat',
      language: 'uk',
      taskId: TASK_ID,
      projectId: 'prj_0000000001',
      model: draft.modelId,
    });

    await until(() => {
      expect(draft.helperBusy).toBe(false);
    });
    draft.loras = [{ name: 'ink.safetensors', strength: 0.8 }];
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(studio.corrected).toHaveLength(2);
    });
    expect(studio.corrected[1]).toMatchObject({
      language: 'uk',
      taskId: TASK_ID,
      model: draft.modelId,
      loras: [{ name: 'ink.safetensors', strength: 0.8 }],
    });
    expect(draft.modelId).not.toBeNull();
  });
});
