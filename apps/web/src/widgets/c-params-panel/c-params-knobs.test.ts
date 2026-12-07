import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { qwenInfo } from '../../testing/fake-models.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { cleanUp, mountReady, pressGenerate, sliderOf, typePrompt } from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';

/** A knob's word in the trees: a word the trees lack fails the test that reads it, never an empty label. */
const knobWord = (name: string): string => {
  const word = w().common.knobs[name];
  if (word === undefined) throw new Error(`the trees have no word for the knob ${name}`);
  return word;
};

afterEach(cleanUp);

/** The Qwen fake with the knobs a template model would read from its graph: a shift, a switch and a choice, one «advanced». */
const withKnobs = (): ReturnType<typeof qwenInfo> => ({
  ...qwenInfo(),
  knobs: [
    {
      name: 'shift',
      kind: 'number',
      default: 3,
      recommended: 3,
      min: 0,
      max: 100,
      step: 0.5,
      track: [0, 10],
    },
    { name: 'swap', kind: 'switch', default: false, recommended: false },
    {
      name: 'style',
      kind: 'choice',
      default: 'regular',
      recommended: 'regular',
      options: ['regular', 'nested'],
    },
    {
      name: 'tail_bias',
      kind: 'number',
      default: 1,
      recommended: 1,
      min: 0,
      max: 2,
      step: 0.1,
      track: [0, 2],
      more: true,
    },
  ],
});

async function open(wrapper: VueWrapper): Promise<void> {
  const toggles = wrapper.findAll('.c-section-header');
  await toggles[toggles.length - 1]?.trigger('click');
}

describe("«Детальніше» → the model's own knobs", () => {
  it('draws a knob per input of the graph with no code for the model, the «advanced» one last, and none for a model without', async () => {
    const studio = fakeParamsStudio();
    studio.models = [withKnobs()];
    const { wrapper } = await mountReady(studio, { detailsOpen: false });
    expect(wrapper.find('.c-model-knobs').exists()).toBe(false);

    await open(wrapper);
    const names = wrapper
      .findAll('.c-model-knobs [data-knob]')
      .map((one) => one.attributes('data-knob'));
    expect(names).toEqual(['shift', 'swap', 'style', 'tail_bias']);
    expect(sliderOf(wrapper, knobWord('shift')).attributes('aria-valuenow')).toBe('3');
    expect(wrapper.get('[data-knob="tail_bias"] [role="slider"]').attributes('aria-valuenow')).toBe(
      '1',
    );

    const plain = await mountReady(fakeParamsStudio(), { detailsOpen: true });
    expect(plain.wrapper.find('.c-model-knobs').exists()).toBe(false);
  });

  it('sends only a knob moved off its default, and a value put back is no departure', async () => {
    const studio = fakeParamsStudio();
    studio.models = [withKnobs()];
    const { wrapper } = await mountReady(studio, { detailsOpen: true });
    const draft = useDraftStore();
    await typePrompt(wrapper, 'кіт');

    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]?.advanced?.params).toBeUndefined();

    const shift = sliderOf(wrapper, knobWord('shift'));
    await shift.trigger('keydown', { key: 'ArrowRight', code: 'ArrowRight' });
    await wrapper.get('[data-knob="swap"] [role="switch"]').trigger('click');
    expect(draft.params).toEqual({ shift: 3.5, swap: true });
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]?.advanced?.params).toEqual({ shift: 3.5, swap: true });

    await shift.trigger('dblclick');
    await wrapper.get('[data-knob="swap"] [role="switch"]').trigger('click');
    expect(draft.params).toEqual({});
  });
});
