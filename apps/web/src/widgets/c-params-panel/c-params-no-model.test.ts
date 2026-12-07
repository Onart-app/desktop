import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, mountPanel, pressGenerate, toastTexts } from './test-harness.ts';

afterEach(cleanUp);

describe('a PC with no model installed', () => {
  it('sends nothing on «Згенерувати» and takes the user to the catalog of image models, with no failure toast', async () => {
    const studio = fakeParamsStudio();
    studio.models = [];
    const { wrapper, router } = mountPanel(studio, { settings: true });
    await until(() => {
      expect(wrapper.find('[data-testid="generate"]').exists()).toBe(true);
    });
    await flushPromises();

    pressGenerate();
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBe('local-models');
    });

    expect(studio.submitted).toEqual([]);
    expect(toastTexts()).toEqual([]);
  });

  it('calls no assistant for a «Задум»: there is no model to write for', async () => {
    const studio = fakeParamsStudio();
    studio.models = [];
    const { wrapper, router } = mountPanel(studio, { settings: true });
    await until(() => {
      expect(wrapper.find('[data-testid="generate"]').exists()).toBe(true);
    });
    await flushPromises();
    useDraftStore().idea = 'a cat';

    pressGenerate();
    await until(() => {
      expect(router.currentRoute.value.query.settings).toBe('local-models');
    });

    expect(studio.corrected).toEqual([]);
  });
});
