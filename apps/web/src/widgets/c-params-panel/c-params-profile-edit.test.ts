import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import { w } from '../../shared/i18n/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { fakeParamsStudio, savedProfile } from '../../testing/params-studio.ts';
import { deleteProfileInMenu } from './preset-menu-harness.ts';
import {
  cellOf,
  cleanUp,
  mountReady,
  nameInput,
  pickRow,
  sliderOf,
  toastTexts,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { QueryClient } from '@tanstack/vue-query';
import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

afterEach(cleanUp);

const BANNER = { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048 };

/** A studio with one own profile, «Банер», and a panel standing on it. */
async function onBanner(
  n = 1,
): Promise<{ wrapper: VueWrapper; studio: ParamsStudio; queryClient: QueryClient }> {
  const studio = fakeParamsStudio();
  studio.profiles.push(savedProfile(n, 'Banner', BANNER));
  const { wrapper, queryClient } = await mountReady(studio);
  await wrapper.get(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`).trigger('click');
  await pickRow('Banner');
  expect(nameInput(wrapper).element.value).toBe('Banner');
  return { wrapper, studio, queryClient };
}

const stepUp = (wrapper: VueWrapper) =>
  sliderOf(wrapper, w().web.entities.frame.params.steps).trigger('keydown', {
    key: 'ArrowRight',
    code: 'ArrowRight',
  });

const openMenuByKey = async (wrapper: VueWrapper) => {
  await nameInput(wrapper).trigger('keydown', { key: 'ArrowDown', code: 'ArrowDown' });
};

describe('a profile that comes back through the history', () => {
  it('costs the panel nothing when the list changes after it: its numbers stay', async () => {
    // an id of its own: the history's id map outlives a test
    const { wrapper, studio, queryClient } = await onBanner(901);
    await deleteProfileInMenu(wrapper, 'Banner');
    await until(() => {
      expect(studio.profiles).toHaveLength(0);
      expect(toastTexts()).toContain(w().web.features.compose.profile.deleted('Banner'));
    });
    const acts = useActStore();
    const row = acts.rows.findLast(
      (one) => one.label === w().web.features.compose.profile.deleted('Banner'),
    );
    await cellOf(wrapper, w().web.entities.modelFiles.roles.diffusion).trigger('click');
    await pickRow('Stub (no GPU)');
    await until(() => {
      expect(cellOf(wrapper, w().web.entities.modelFiles.roles.diffusion).text()).toContain(
        'Stub (no GPU)',
      );
    });
    await stepUp(wrapper);
    // the journal rolls back to right after the delete (the step on the slider and the other model go first), then the delete itself
    expect((await acts.goTo(row?.id ?? '')).kind).toBe('done');
    const steps = sliderOf(wrapper, w().web.entities.frame.params.steps).attributes(
      'aria-valuenow',
    );

    expect((await acts.flipLatest('undo')).kind).toBe('done');
    await until(() => {
      expect(studio.profiles).toHaveLength(1);
    });
    // the list changes later, as it does on the page: a foreign key would cost the panel its numbers here
    studio.profiles.push(savedProfile(902, 'Ще один', BANNER));
    await queryClient.invalidateQueries();
    await flushPromises();

    expect(sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow')).toBe(
      steps,
    );
  });
});

describe('changing an own profile', () => {
  it('writes the values into that same profile with ✓', async () => {
    const { wrapper, studio } = await onBanner();
    await stepUp(wrapper);
    await wrapper
      .get(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`)
      .trigger('click');

    await until(() => {
      expect(studio.updated).toEqual(['prf_0000000001']);
    });
    expect(studio.profiles).toHaveLength(1);
    expect(studio.profiles[0]).toMatchObject({ id: 'prf_0000000001', name: 'Banner' });
    expect(studio.profiles[0]?.values).toMatchObject({ steps: 31, cfg: 1, cfgWithNegative: 3 });
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.compose.profile.updated('Banner'));
      expect(nameInput(wrapper).element.value).toBe('Banner');
    });
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(false);
    expect(sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow')).toBe(
      '31',
    );
  });

  it('offers «Скасувати» after ✓ that writes the old values back', async () => {
    const { wrapper, studio } = await onBanner();
    await stepUp(wrapper);
    await wrapper
      .get(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`)
      .trigger('click');
    await until(() => {
      expect(studio.profiles[0]?.values.steps).toBe(31);
      expect(toastTexts()).toContain(w().web.features.compose.profile.updated('Banner'));
    });

    undoLastToast();
    await until(() => {
      expect(studio.profiles[0]?.values).toMatchObject({ steps: 30, cfg: 1, longSide: 2048 });
      expect(studio.updated).toEqual(['prf_0000000001', 'prf_0000000001']);
    });
    // the panel still holds 31, so the profile reads as changed again
    await until(() => {
      expect(
        wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
      ).toBe(true);
    });
  });

  it('saves the negative’s cfg into cfgWithNegative and leaves the other cfg alone', async () => {
    const { wrapper, studio } = await onBanner();
    await wrapper.findAll('.c-section-header')[0]?.trigger('click');
    await stepUp(wrapper);
    await wrapper
      .get(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`)
      .trigger('click');
    await until(() => {
      expect(studio.updated).toHaveLength(1);
    });
    expect(studio.profiles[0]?.values).toMatchObject({ steps: 31, cfg: 1, cfgWithNegative: 3 });
  });

  it('drops the changes when the profile is chosen again from the menu', async () => {
    const { wrapper, studio } = await onBanner();
    await stepUp(wrapper);
    expect(sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow')).toBe(
      '31',
    );

    await openMenuByKey(wrapper);
    await pickRow('Banner');
    expect(sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow')).toBe(
      '30',
    );
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(false);
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`).exists(),
    ).toBe(true);
    expect(studio.updated).toEqual([]);
  });

  it('keeps ✓ and says why when the studio refuses the update', async () => {
    const { wrapper, studio } = await onBanner();
    await stepUp(wrapper);
    studio.profiles = [];
    await wrapper
      .get(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`)
      .trigger('click');
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.compose.profile.changesNotSaved);
    });
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(true);
  });
});

describe('changing a built-in profile', () => {
  it('stays «Свій» with ✓ only once a name is typed, and never updates anything', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    await stepUp(wrapper);
    expect(nameInput(wrapper).attributes('placeholder')).toBe(
      w().web.widgets.cParamsPanel.profile.custom,
    );
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(false);
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`).exists(),
    ).toBe(true);

    await nameInput(wrapper).trigger('focus');
    await nameInput(wrapper).setValue('Mine');
    await wrapper.get('[aria-label="Зберегти профіль"]').trigger('click');
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual(['Mine']);
    });
    expect(studio.updated).toEqual([]);
  });
});

/** The name the nth copy of the «Стандарт» built-in profile gets: the name, «копія», and its number from the second. */
const copyName = (n: number): string =>
  [
    w().web.shared.lib.profileWords.standard,
    w().web.features.compose.copySuffix,
    ...(n > 1 ? [String(n)] : []),
  ].join(' ');

/** The «Дублювати» button at the end of the built-in profile's row. */
const copyButton = (name: string): HTMLElement | null =>
  document.body.querySelector<HTMLElement>(`[data-menu-trail="copy:${name}"]`);
/** The name field of the copy’s page, which the menu shows after «Дублювати». */
const rowField = (): HTMLInputElement | null =>
  document.body.querySelector<HTMLInputElement>('.c-menu .c-name-field__input');

describe('«Дублювати» on a built-in row', () => {
  it('saves the built-in numbers (not the panel’s) as «<name> копія», keeps the panel as it is and opens the copy’s page with its name focused', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    await stepUp(wrapper);
    await wrapper
      .get(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`)
      .trigger('click');
    copyButton('standard')?.click();

    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual([copyName(1)]);
    });
    expect(studio.profiles[0]?.values).toEqual({
      steps: 25,
      cfg: 1,
      cfgWithNegative: 2.5,
      longSide: 1024,
    });
    // the copy is not applied: the panel keeps its changed steps on the profile it stood on
    expect(sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow')).toBe(
      '26',
    );
    expect(wrapper.find(`[aria-label^="${w().common.delete}"]`).exists()).toBe(false);
    // the menu stays open on the copy’s page, its name focused
    await until(() => {
      expect(rowField()?.value).toBe(copyName(1));
      expect(document.activeElement).toBe(rowField());
    });
    const field = rowField();
    if (field === null) {
      throw new Error('no field');
    }
    field.value = 'My sketch';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }),
    );
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual(['My sketch']);
    });
  });

  it('never repeats a name: «копія», «копія 2», and a copy of a copy counts from the original', async () => {
    const { wrapper, studio } = await mountReady(fakeParamsStudio());
    for (const expected of [
      [copyName(1)],
      [copyName(1), copyName(2)],
      [copyName(1), copyName(2), copyName(3)],
    ]) {
      await wrapper
        .get(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`)
        .trigger('click');
      copyButton('standard')?.click();
      await until(() => {
        expect(studio.profiles.map((one) => one.name)).toEqual(expected);
      });
      await until(() => {
        expect(rowField()?.value).toBe(expected.at(-1));
      });
      rowField()?.blur();
      await flushPromises();
      // a press away from the menu closes it before the next copy
      document.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await nextTick();
    }
  });
});
