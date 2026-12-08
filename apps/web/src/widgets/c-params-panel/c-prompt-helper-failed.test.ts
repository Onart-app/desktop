import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { toasts } from '../../shared/ui/index.ts';
import { withHelperModel } from '../../testing/helper-studio.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, mountReady, toastTexts } from './test-harness.ts';

afterEach(cleanUp);

describe('the prompt helper row while the assistant’s start has failed', () => {
  it('a press sends nothing and says why, the failure kept for the bell, with the way to «Асистент»', async () => {
    const studio = fakeParamsStudio();
    withHelperModel(studio);
    studio.client = {
      ...studio.client,
      llm: {
        ...studio.client.llm,
        server: () =>
          Promise.resolve({
            source: 'studio' as const,
            state: 'failed' as const,
            reason: 'out-of-memory' as const,
            since: '2026-01-01T00:00:00.000Z',
          }),
      },
    };
    const { wrapper } = await mountReady(studio);
    const failed = w().web.entities.llm.helperCell.failed(w().common.assistant);
    await wrapper.get('.c-correction-row textarea').setValue('a fox in snow');
    // the square says the failure in its tooltip and still takes the press
    await until(() => {
      expect(wrapper.get('[data-testid="idea-write"]').attributes('aria-label')).toContain(failed);
    });

    await wrapper.get('[data-testid="idea-write"]').trigger('click');
    await flushPromises();

    expect(studio.corrected).toEqual([]);
    expect(toastTexts()).toHaveLength(1);
    expect(toastTexts()[0]).toContain(failed);
    expect(toasts.at(-1)).toMatchObject({ failed: true, action: { label: w().common.assistant } });
  });
});
