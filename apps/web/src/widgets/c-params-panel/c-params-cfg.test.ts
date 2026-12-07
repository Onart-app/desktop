import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { qwenInfo } from '../../testing/fake-models.ts';
import { cleanUp, mountReady } from './test-harness.ts';

afterEach(cleanUp);

/** The Qwen fake with the cfg range fixed to one value, as a distilled model (Turbo, schnell) declares it. */
const fixedCfg = (): ReturnType<typeof qwenInfo> => ({
  ...qwenInfo(),
  cfg: { min: 1, max: 1, step: 0.5 },
});

describe('«Сила промту»', () => {
  it('is not drawn for a model whose cfg cannot change', async () => {
    const studio = fakeParamsStudio();
    studio.models = [{ ...fixedCfg(), samplers: [], schedulers: [] }];
    const { wrapper } = await mountReady(studio);

    expect(wrapper.find(`[aria-label="${w().web.entities.frame.params.cfg}"]`).exists()).toBe(
      false,
    );
  });

  it('holds a typed cfg to the model’s own range: a larger one becomes its largest, a negative one its least', async () => {
    const { wrapper } = await mountReady(fakeParamsStudio());
    const slider = () => wrapper.get(`[aria-label="${w().web.entities.frame.params.cfg}"]`);
    const type = async (text: string): Promise<void> => {
      await slider().trigger('keydown', { key: 'Enter', code: 'Enter' });
      await wrapper.get('.c-slider__input').setValue(text);
      await wrapper.get('.c-slider__input').trigger('keydown', { key: 'Enter', code: 'Enter' });
    };

    await type('5');
    expect(slider().attributes('aria-valuenow')).toBe('5');
    await type(String(qwenInfo().cfg.max + 1));
    expect(slider().attributes('aria-valuenow')).toBe(String(qwenInfo().cfg.max));
    await type('-1');
    expect(slider().attributes('aria-valuenow')).toBe(String(qwenInfo().cfg.min));
  });

  it('holds a typed step count to the model’s own range', async () => {
    const { wrapper } = await mountReady(fakeParamsStudio());
    const slider = () => wrapper.get(`[aria-label="${w().web.entities.frame.params.steps}"]`);
    const type = async (text: string): Promise<void> => {
      await slider().trigger('keydown', { key: 'Enter', code: 'Enter' });
      await wrapper.get('.c-slider__input').setValue(text);
      await wrapper.get('.c-slider__input').trigger('keydown', { key: 'Enter', code: 'Enter' });
    };

    await type('9999');
    expect(slider().attributes('aria-valuenow')).toBe(String(qwenInfo().steps.max));
    await type('-5');
    expect(slider().attributes('aria-valuenow')).toBe(String(qwenInfo().steps.min));
  });
});
