import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeParamsStudio, savedProfile } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { askItem, rowByLabel } from './preset-menu-harness.ts';
import { key, page, pageOpen, pageSlider, tick } from './profile-page-harness.ts';
import { cleanUp, mountReady } from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';

afterEach(cleanUp);

const params = () => w().web.entities.frame.params;
const BANNER = { steps: 8, cfg: 1, cfgWithNegative: 1, longSide: 1024 };

/** The editor of an own profile «Banner» (stored as `stored`) on the first model of a studio the test shaped. */
async function openEditor(
  shape: (studio: ParamsStudio) => void,
  stored = BANNER,
): Promise<ParamsStudio> {
  const studio = fakeParamsStudio();
  studio.profiles.push(savedProfile(1, 'Banner', stored));
  shape(studio);
  const { wrapper } = await mountReady(studio);
  await wrapper.get(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`).trigger('click');
  await until(() => {
    expect(rowByLabel('Banner')).toBeDefined();
  });
  await askItem('Banner');
  await until(() => {
    expect(pageOpen()).toBe(true);
  });
  return studio;
}

const hasSlider = (label: string): boolean =>
  page().querySelector(`[role="slider"][aria-label="${label}"]`) !== null;

/** Types `text` into the editor's slider and commits it with Enter. */
async function typeInto(label: string, text: string): Promise<void> {
  key(pageSlider(label), 'Enter');
  await until(() => {
    expect(page().querySelector(`input[aria-label^="${label}: "]`)).not.toBeNull();
  });
  const input = page().querySelector<HTMLInputElement>(`input[aria-label^="${label}: "]`);
  if (input === null) {
    throw new Error('no number field');
  }
  input.value = text;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  key(input, 'Enter');
  await flushPromises();
}

describe('the profile editor draws the panel’s cells', () => {
  it('draws no «Кроки», «Сила промту» or «Сила з негативом» on a model that fixes its steps and cfg and takes no negative', async () => {
    await openEditor((studio) => {
      const [model] = studio.models;
      if (model !== undefined) {
        model.steps = { min: 8, max: 8 };
        model.cfg = { min: 1, max: 1, step: 0.1 };
        model.supports = { ...model.supports, negative: false };
      }
    });
    expect(hasSlider(params().steps)).toBe(false);
    expect(hasSlider(params().cfg)).toBe(false);
    expect(hasSlider(w().web.features.compose.profile.cfgWithNegative)).toBe(false);
    expect(hasSlider(params().size)).toBe(true);
  });

  it('saves a fixed range’s one value where the profile stored another, so the save is never refused', async () => {
    const studio = await openEditor(
      (shaped) => {
        const [model] = shaped.models;
        if (model !== undefined) {
          model.steps = { min: 8, max: 8 };
        }
      },
      { ...BANNER, steps: 16 },
    );
    await typeInto(params().size, '1000');

    tick().click();
    await until(() => {
      expect(studio.profiles[0]?.values.steps).toBe(8);
    });
  });
});

describe('a number typed into the profile editor', () => {
  it.each([
    { max: 12, typed: '16' },
    { max: 60, typed: '100' },
  ])('takes bound $max for $typed, and the save passes', async ({ max, typed }) => {
    const studio = await openEditor((shaped) => {
      const [model] = shaped.models;
      if (model !== undefined) {
        model.steps = { min: 1, max };
      }
    });
    await typeInto(params().steps, typed);
    expect(pageSlider(params().steps).getAttribute('aria-valuenow')).toBe(String(max));

    tick().click();
    await until(() => {
      expect(studio.profiles[0]?.values.steps).toBe(max);
    });
  });
});
