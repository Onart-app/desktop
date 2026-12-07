import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { cleanUp, countField, mountReady, pressGenerate, typePrompt } from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const mounted = (studio: ParamsStudio = fakeParamsStudio()) => mountReady(studio);

describe('format, count and seed', () => {
  it('steps the count by one with −, +, the wheel and the arrows, from 1 to the most a request takes', async () => {
    const { wrapper, studio } = await mounted();
    const count = countField(wrapper);
    const stepper = wrapper.get('.c-stepper');
    // the wheel turns the count only while it is focused (the c-stepper unit test holds the rule)
    count.element.focus();
    await stepper.trigger('wheel', { deltaY: -100 });
    expect(count.element.value).toBe('3');
    await wrapper.get('[aria-label="Більше кадрів"]').trigger('click');
    expect(count.element.value).toBe('4');
    await count.trigger('keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    await count.trigger('keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    expect(count.element.value).toBe('2');
    for (let i = 0; i < 9; i += 1) {
      await stepper.trigger('wheel', { deltaY: 100 });
    }
    expect(count.element.value).toBe('1');
    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(studio.submitted[0]?.seeds).toEqual({ count: 1 });
    });
  });

  it('fixes the seed with the lock or by typing, and sends it with the frames after it', async () => {
    const { wrapper, studio } = await mounted();
    const lock = (): HTMLElement =>
      wrapper.get<HTMLElement>(
        '[aria-label="Ще немає сиду"], [aria-label="Зафіксувати сид"], [aria-label="Зробити випадковим"]',
      ).element;
    const seed = wrapper.get<HTMLInputElement>('input[placeholder="випадковий"]');
    // no seed yet: the lock refuses and its tooltip is the fact
    const idle = wrapper.get('[aria-label="Ще немає сиду"]');
    expect(idle.attributes('aria-disabled')).toBe('true');
    await idle.trigger('click');
    expect(lock().getAttribute('aria-pressed')).toBe('false');
    expect(seed.element.value).toBe('');

    await seed.setValue('4x2');
    expect(seed.element.value).toBe('42');
    expect(lock().getAttribute('aria-pressed')).toBe('true');
    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]?.seeds).toEqual({ from: 42, to: 43 });

    lock().click();
    await nextTick();
    expect(lock().getAttribute('aria-pressed')).toBe('false');
    // random again: the field says so, the number waits behind the lock
    expect(seed.element.value).toBe('');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]?.seeds).toEqual({ count: 2 });
  });

  it('says «випадковий» after a random send and shows the seed the studio drew only once it is locked', async () => {
    const { wrapper, studio } = await mounted();
    studio.drawnSeed = 987654;
    await typePrompt(wrapper, 'банер');
    pressGenerate();
    await until(() => {
      expect(wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.fixSeed}"]`).exists()).toBe(
        true,
      );
    });
    const seed = wrapper.get<HTMLInputElement>('input[placeholder="випадковий"]');
    expect(seed.element.value).toBe('');
    expect(
      wrapper
        .get(`[aria-label="${w().web.widgets.cParamsPanel.fixSeed}"]`)
        .attributes('aria-pressed'),
    ).toBe('false');
    await wrapper.get(`[aria-label="${w().web.widgets.cParamsPanel.fixSeed}"]`).trigger('click');
    expect(
      wrapper
        .get(`[aria-label="${w().web.widgets.cParamsPanel.makeRandom}"]`)
        .attributes('aria-pressed'),
    ).toBe('true');
    expect(seed.element.value).toBe('987654');
  });
});
