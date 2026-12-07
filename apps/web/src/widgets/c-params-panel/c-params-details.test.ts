import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { withExternalHelper, withHelperModel } from '../../testing/helper-studio.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, mountReady, sliderOf, typePrompt } from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

/** Opens «Детальніше» and, with a helper on the panel, its «Асистент» tab. */
async function openHelperTab(wrapper: VueWrapper): Promise<void> {
  const toggles = wrapper.findAll('.c-section-header');
  await toggles[toggles.length - 1]?.trigger('click');
  await until(() => {
    expect(wrapper.find('[data-testid="details-tabs"]').exists()).toBe(true);
  });
  const tab = wrapper
    .findAll('[data-testid="details-tabs"] button')
    .find((one) => one.text() === 'Асистент');
  await tab?.trigger('click');
}

const helperButton = (wrapper: VueWrapper) =>
  wrapper.get('.c-correction-row [aria-label*="промт"]');

describe('«Детальніше» → «Асистент»', () => {
  it('rides the next ✦ call with the moved value only, and the reset returns to the model’s own so the call after it carries none', async () => {
    const studio = fakeParamsStudio();
    const model = withHelperModel(studio);
    const { wrapper } = await mountReady(studio, { detailsOpen: false });
    const draft = useDraftStore();
    await openHelperTab(wrapper);
    await typePrompt(wrapper, 'кіт');

    const temperature = sliderOf(wrapper, 'Температура');
    expect(temperature.attributes('aria-valuenow')).toBe(String(model.effective.temperature));
    await temperature.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    expect(draft.helperSampling).toEqual({ temperature: 0.75 });

    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(studio.corrected).toHaveLength(1);
    });
    expect(studio.corrected[0]?.sampling).toEqual({ temperature: 0.75 });
    await until(() => {
      expect(draft.helperBusy).toBe(false);
    });

    await temperature.trigger('dblclick');
    expect(temperature.attributes('aria-valuenow')).toBe(String(model.effective.temperature));
    expect(draft.helperSampling).toEqual({});
    await helperButton(wrapper).trigger('click');
    await until(() => {
      expect(studio.corrected).toHaveLength(2);
    });
    expect(studio.corrected[1]).not.toHaveProperty('sampling');
  });

  it('gives another server the same sliders on its own temperature, and keeps the moved value alone in the draft', async () => {
    const studio = fakeParamsStudio();
    withExternalHelper(studio, 0.4);
    const { wrapper } = await mountReady(studio, { detailsOpen: false });
    const draft = useDraftStore();
    await openHelperTab(wrapper);

    expect(sliderOf(wrapper, w().common.temperature).attributes('aria-valuenow')).toBe('0.4');
    await sliderOf(wrapper, 'Top-k').trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    expect(Object.keys(draft.helperSampling)).toEqual(['topK']);
  });

  it('keeps the image tab for a model with no sampler to choose (its steps and seed stay there) beside the helper’s, under a well', async () => {
    const alone = fakeParamsStudio();
    alone.models = alone.models.map((one) => ({ ...one, samplers: [], schedulers: [] }));
    withHelperModel(alone);
    const { wrapper } = await mountReady(alone, { detailsOpen: false });
    await until(() => {
      expect(wrapper.text()).toContain(w().web.widgets.cParamsPanel.details);
    });
    const toggles = wrapper.findAll('.c-section-header');
    await toggles[toggles.length - 1]?.trigger('click');
    expect(wrapper.findAll('[data-testid="details-tabs"] button').map((one) => one.text())).toEqual(
      [w().web.entities.workspace.look.icons.image, w().common.assistant],
    );
    expect(wrapper.find(`[aria-label="${w().web.entities.frame.params.steps}"]`).exists()).toBe(
      true,
    );
    expect(wrapper.text()).not.toContain(w().web.widgets.cParamsPanel.sampler);
    await wrapper
      .findAll('[data-testid="details-tabs"] button')
      .find((one) => one.text() === 'Асистент')
      ?.trigger('click');
    expect(wrapper.find('[data-testid="helper-slider-temperature"]').exists()).toBe(true);
    expect(wrapper.find(`[aria-label="${w().web.entities.frame.params.steps}"]`).exists()).toBe(
      false,
    );
  });
});
