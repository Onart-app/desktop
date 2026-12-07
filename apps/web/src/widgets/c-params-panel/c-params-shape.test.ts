import { afterEach, describe, expect, it } from 'vitest';

import { useDraftStore } from '../../features/compose/index.ts';
import { withStyleMode } from '../../testing/fake-models.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { A, cleanUp, mountReady, pressGenerate } from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

/** A studio whose first model has a mode of its own shape: a style picture is all it needs, one of the two knobs, no LoRAs. */
function styleStudio(): ParamsStudio {
  const studio = fakeParamsStudio();
  const [first] = studio.models;
  if (first !== undefined) {
    studio.models[0] = withStyleMode(first);
  }
  return studio;
}

const loraRow = (wrapper: VueWrapper) => wrapper.find('section[aria-label="LoRA"]');
const knobLabels = (wrapper: VueWrapper) =>
  wrapper.findAll('.c-model-knobs .c-slider').map((one) => one.text());

/** The style picture is in the panel: the mode that takes it is the one the request goes in. */
async function holdStyle(wrapper: VueWrapper): Promise<void> {
  useDraftStore().images = {
    style: [{ kind: 'frame', id: A, name: A, thumb: `thumb:${A}` }],
  };
  await wrapper.vm.$nextTick();
}

describe('a mode that declares its shape', () => {
  it('generates with an empty prompt, without LoRAs and with only its own knobs', async () => {
    const { wrapper, studio } = await mountReady(styleStudio());
    const draft = useDraftStore();
    draft.loras = [{ name: 'a.safetensors', strength: 0.8 }];
    draft.params = { shift: 5, grain: 0.5 };
    expect(loraRow(wrapper).exists()).toBe(true);
    expect(knobLabels(wrapper)).toHaveLength(2);

    await holdStyle(wrapper);
    expect(loraRow(wrapper).exists()).toBe(false);
    expect(knobLabels(wrapper)).toHaveLength(1);

    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    const [sent] = studio.submitted;
    expect(sent).toMatchObject({ mode: 'restyle', prompt: '' });
    expect(sent).not.toHaveProperty('loras');
    expect(sent?.advanced?.params).toEqual({ shift: 5 });
    // what the mode left out is still in the draft for a mode that takes it
    expect(draft.loras).toHaveLength(1);
    expect(draft.params).toEqual({ shift: 5, grain: 0.5 });
  });
});
