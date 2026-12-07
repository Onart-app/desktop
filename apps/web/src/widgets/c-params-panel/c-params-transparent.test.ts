import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio } from '../../testing/params-studio.ts';
import { cellOf, cleanUp, mountReady, pickRow, pressGenerate, typePrompt } from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const toggle = (wrapper: VueWrapper) =>
  wrapper.find<HTMLButtonElement>(
    '.c-prompt-fields__head [aria-label$="прозорим"], .c-prompt-fields__head [aria-label="Зняти прозорість"]',
  );

describe('«Прозорий фон»', () => {
  it('is a pressed toggle that swaps its label, and the request carries it', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mountReady(studio);
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('false');
    expect(toggle(wrapper).attributes('aria-label')).toBe(
      w().web.widgets.cParamsPanel.makeTransparent,
    );
    await toggle(wrapper).trigger('click');
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('true');
    expect(toggle(wrapper).attributes('aria-label')).toBe(
      w().web.widgets.cParamsPanel.clearTransparency,
    );
    await typePrompt(wrapper, 'лисиця');
    pressGenerate();
    await until(() => {
      expect(studio.submitted.at(-1)?.transparent).toBe(true);
    });
  });

  it('sends nothing while it is off', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mountReady(studio);
    await typePrompt(wrapper, 'лисиця');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(1);
    });
    expect(studio.submitted[0]).not.toHaveProperty('transparent');
  });

  it('survives a profile switch, and a switch to a model that cannot drops it', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mountReady(studio);
    await toggle(wrapper).trigger('click');
    await wrapper.get('[aria-label="Профілі"]').trigger('click');
    await pickRow('Деталь');
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('true');

    await cellOf(wrapper, 'Модель').trigger('click');
    await pickRow('Stub (no GPU)');
    expect(toggle(wrapper).exists()).toBe(false);
    await cellOf(wrapper, 'Модель').trigger('click');
    await pickRow('Qwen-Image 2.1');
    expect(toggle(wrapper).attributes('aria-pressed')).toBe('false');
  });

  it('is hidden for a model without support', async () => {
    const { wrapper } = await mountReady(fakeParamsStudio());
    await cellOf(wrapper, 'Модель').trigger('click');
    await pickRow('Stub (no GPU)');
    expect(toggle(wrapper).exists()).toBe(false);
  });
});
