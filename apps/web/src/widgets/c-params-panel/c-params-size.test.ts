import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { qwenInfo, withoutLimits } from '../../testing/fake-models.ts';
import { fakeParamsStudio, savedProfile } from '../../testing/params-studio.ts';
import {
  cleanUp,
  mountReady,
  nameInput,
  pressGenerate,
  sliderOf,
  typePrompt,
  typeSide,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { SavedProfile } from '@onart/contracts';
import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const mounted = (studio: ParamsStudio = fakeParamsStudio()) => mountReady(studio);

const width = (wrapper: VueWrapper) => sliderOf(wrapper, 'Ширина');
const height = (wrapper: VueWrapper) => sliderOf(wrapper, 'Висота');
const sizeOf = (wrapper: VueWrapper): string =>
  `${width(wrapper).attributes('aria-valuenow') ?? ''}×${height(wrapper).attributes('aria-valuenow') ?? ''}`;
const lock = (wrapper: VueWrapper) => wrapper.get('[data-testid="size-cells"] .c-icon-button');
const tile = (wrapper: VueWrapper, ratio: string) => {
  const found = wrapper.findAll('.c-segmented__item').find((one) => one.text() === ratio);
  if (found === undefined) {
    throw new Error(`no format tile ${ratio}`);
  }
  return found;
};
const litTiles = (wrapper: VueWrapper): string[] =>
  wrapper.findAll('.c-segmented__item[aria-pressed="true"]').map((one) => one.text());
const press = (slider: ReturnType<typeof width>, key: string) =>
  slider.trigger('keydown', { key, code: key });

async function send(wrapper: VueWrapper, studio: ParamsStudio, n: number): Promise<void> {
  await typePrompt(wrapper, 'банер');
  pressGenerate();
  await until(() => {
    expect(studio.submitted).toHaveLength(n);
  });
}

describe('«Ширина | Висота»', () => {
  it('follows the format and the profile «Розмір» (pixel count) in whole pixels', async () => {
    const { wrapper } = await mounted();
    await tile(wrapper, '16:9').trigger('click');
    expect(sizeOf(wrapper)).toBe('1360×765');
    await tile(wrapper, '9:16').trigger('click');
    expect(sizeOf(wrapper)).toBe('765×1360');
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit3', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.detail);
    expect(sizeOf(wrapper)).toBe('1152×2048');
  });

  it('keeps the ratio while locked: one slider moves the other, inside the limits', async () => {
    const { wrapper, studio } = await mounted();
    await tile(wrapper, '16:9').trigger('click');
    expect(width(wrapper).attributes('aria-valuemin')).toBe('455');
    expect(width(wrapper).attributes('aria-valuemax')).toBe('2048');
    expect(height(wrapper).attributes('aria-valuemin')).toBe('256');
    expect(height(wrapper).attributes('aria-valuemax')).toBe('1152');
    await press(width(wrapper), 'ArrowRight');
    expect(sizeOf(wrapper)).toBe('1361×766');
    await press(height(wrapper), 'ArrowRight');
    expect(sizeOf(wrapper)).toBe('1364×767');
    expect(litTiles(wrapper)).toEqual(['16:9']);
    await send(wrapper, studio, 1);
    expect(studio.submitted[0]?.aspect).toEqual({ width: 1364, height: 767 });
  });

  it('sends the ratio while the size is the profile own, also after a slider came back to it', async () => {
    const { wrapper, studio } = await mounted();
    await tile(wrapper, '4:3').trigger('click');
    await send(wrapper, studio, 1);
    expect(studio.submitted[0]?.aspect).toBe('4:3');
    await press(width(wrapper), 'ArrowRight');
    await press(width(wrapper), 'ArrowLeft');
    expect(sizeOf(wrapper)).toBe('1184×888');
    pressGenerate();
    await until(() => {
      expect(studio.submitted).toHaveLength(2);
    });
    expect(studio.submitted[1]?.aspect).toBe('4:3');
  });

  it('frees the sides when the chain is released: each moves alone and no ratio is lit', async () => {
    const { wrapper, studio } = await mounted();
    await lock(wrapper).trigger('click');
    expect(lock(wrapper).attributes('aria-pressed')).toBe('false');
    expect(lock(wrapper).attributes('aria-label')).toBe(w().web.widgets.cParamsPanel.lockRatio);
    expect(litTiles(wrapper)).toEqual([]);
    expect(width(wrapper).attributes('aria-valuemin')).toBe('256');
    expect(height(wrapper).attributes('aria-valuemax')).toBe('2048');

    await press(width(wrapper), 'ArrowRight');
    await press(width(wrapper), 'ArrowRight');
    await press(height(wrapper), 'ArrowLeft');
    expect(sizeOf(wrapper)).toBe('1026×1023');
    await send(wrapper, studio, 1);
    expect(studio.submitted[0]?.aspect).toEqual({ width: 1026, height: 1023 });
  });

  it('keeps the long side when a format is pressed: the nudged size is the sliders’, not a «Розмір»', async () => {
    const { wrapper, studio } = await mounted();
    await tile(wrapper, '4:3').trigger('click');
    await press(width(wrapper), 'ArrowRight');
    expect(sizeOf(wrapper)).toBe('1185×889');
    expect(litTiles(wrapper)).toEqual(['4:3']);
    // pressing the lit format lays 4:3 on the same long side
    await tile(wrapper, '4:3').trigger('click');
    expect(sizeOf(wrapper)).toBe('1185×889');
    expect(litTiles(wrapper)).toEqual(['4:3']);
    await send(wrapper, studio, 1);
    expect(studio.submitted[0]?.aspect).toEqual({ width: 1185, height: 889 });
  });

  it('resets a slider to the profile size on a double click, and Backspace', async () => {
    const { wrapper, studio } = await mounted();
    await tile(wrapper, '16:9').trigger('click');
    await press(width(wrapper), 'ArrowRight');
    await press(width(wrapper), 'ArrowRight');
    expect(sizeOf(wrapper)).toBe('1362×766');
    await width(wrapper).trigger('dblclick');
    expect(sizeOf(wrapper)).toBe('1360×765');
    await press(height(wrapper), 'ArrowRight');
    await press(height(wrapper), 'Backspace');
    expect(sizeOf(wrapper)).toBe('1360×765');
    await send(wrapper, studio, 1);
    expect(studio.submitted[0]?.aspect).toBe('16:9');
  });

  it('keeps a typed side as typed, the locked partner the nearest whole pixel', async () => {
    const { wrapper, studio } = await mounted();
    await tile(wrapper, '4:3').trigger('click');
    await typeSide(wrapper, 'Ширина', '400');
    expect(sizeOf(wrapper)).toBe('400×300');
    await typeSide(wrapper, 'Ширина', '401');
    expect(sizeOf(wrapper)).toBe('401×301');
    await tile(wrapper, '16:9').trigger('click');
    await typeSide(wrapper, 'Ширина', '1920');
    expect(sizeOf(wrapper)).toBe('1920×1080');
    expect(litTiles(wrapper)).toEqual(['16:9']);
    await send(wrapper, studio, 1);
    expect(studio.submitted[0]?.aspect).toEqual({ width: 1920, height: 1080 });
  });

  it('drops the sizes with the profile and the model, and shows «Свій» while they differ', async () => {
    const { wrapper } = await mounted();
    expect(nameInput(wrapper).attributes('placeholder')).not.toBe(
      w().web.widgets.cParamsPanel.profile.custom,
    );
    await press(width(wrapper), 'ArrowRight');
    expect(nameInput(wrapper).element.value).toBe('');
    expect(nameInput(wrapper).attributes('placeholder')).toBe(
      w().web.widgets.cParamsPanel.profile.custom,
    );
    await press(width(wrapper), 'ArrowLeft');
    expect(nameInput(wrapper).element.value).toBe(w().web.shared.lib.profileWords.standard);

    await lock(wrapper).trigger('click');
    await press(width(wrapper), 'ArrowRight');
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit2', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(sizeOf(wrapper)).toBe('1024×1024');
    expect(lock(wrapper).attributes('aria-pressed')).toBe('true');
    expect(litTiles(wrapper)).toEqual(['1:1']);
  });

  it('saves no size or ratio into a profile: it opens on the panel’s ratio at its own «Розмір»', async () => {
    const studio = fakeParamsStudio();
    const { wrapper } = await mounted(studio);
    await lock(wrapper).trigger('click');
    await press(width(wrapper), 'ArrowRight');
    await nameInput(wrapper).trigger('focus');
    await nameInput(wrapper).setValue('Wide');
    await wrapper.get('[aria-label="Зберегти профіль"]').trigger('click');
    await until(() => {
      expect(studio.profiles).toHaveLength(1);
    });
    expect(studio.profiles[0]?.values).not.toHaveProperty('aspect');

    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit1', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(sizeOf(wrapper)).toBe('768×768');
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit4', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(nameInput(wrapper).element.value).toBe('Wide');
    expect(sizeOf(wrapper)).toBe('1024×1024');
    expect(lock(wrapper).attributes('aria-pressed')).toBe('true');
    expect(litTiles(wrapper)).toEqual(['1:1']);
  });

  it('opens a legacy row that stored a size at the panel’s ratio and its «Розмір», not at the stored size', async () => {
    const studio = fakeParamsStudio();
    studio.profiles.push(
      savedProfile(1, 'Banner', {
        steps: 30,
        cfg: 1,
        cfgWithNegative: 3,
        longSide: 2048,
        aspect: { width: 1000, height: 640 },
      } as SavedProfile['values']),
    );
    const { wrapper } = await mounted(studio);
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit4', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(nameInput(wrapper).element.value).toBe('Banner');
    expect(sizeOf(wrapper)).toBe('2048×2048');
    expect(lock(wrapper).attributes('aria-pressed')).toBe('true');
    // not «changed» the moment it is applied: no ✓ «Зберегти зміни»
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(false);
  });

  it('keeps the ratio the user chose when a profile is applied', async () => {
    const studio = fakeParamsStudio();
    studio.profiles.push(
      savedProfile(1, 'Frame', { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048 }),
    );
    const { wrapper } = await mounted(studio);
    await tile(wrapper, '4:3').trigger('click');
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit4', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(nameInput(wrapper).element.value).toBe('Frame');
    expect(litTiles(wrapper)).toEqual(['4:3']);
    // a ratio change never departs from a profile
    await tile(wrapper, '16:9').trigger('click');
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(false);
    expect(nameInput(wrapper).element.value).toBe('Frame');
  });

  it('does not count a profile as changed on a model without limits', async () => {
    const studio = fakeParamsStudio();
    studio.models = [withoutLimits(qwenInfo()), ...studio.models.slice(1)];
    studio.profiles.push(
      savedProfile(1, 'Banner', {
        steps: 30,
        cfg: 1,
        cfgWithNegative: 3,
        longSide: 2048,
        aspect: { width: 1000, height: 640 },
      } as SavedProfile['values']),
    );
    const { wrapper } = await mounted(studio);
    window.dispatchEvent(
      new KeyboardEvent('keydown', { code: 'Digit4', altKey: true, bubbles: true }),
    );
    await nextTick();
    expect(nameInput(wrapper).element.value).toBe('Banner');
    expect(wrapper.find('[data-testid="size-cells"]').exists()).toBe(false);
    // not «changed» the moment it is applied: no ✓ «Зберегти зміни»
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(false);
  });
});
