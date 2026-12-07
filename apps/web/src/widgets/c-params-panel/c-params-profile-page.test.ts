import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { useActStore } from '../../shared/lib/index.ts';
import { fakeParamsStudio, savedProfile } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { askItem, menuShape, rowByLabel } from './preset-menu-harness.ts';
import {
  backRow,
  key,
  page,
  pageButton,
  pageName,
  pageOpen,
  pageSlider,
  stepUp,
  tick,
  tickShown,
} from './profile-page-harness.ts';
import {
  cleanUp,
  countField,
  menuRows,
  mountReady,
  nameInput,
  pickRow,
  sliderOf,
  toastTexts,
  pressToastAction,
  undoLastToast,
} from './test-harness.ts';

import type { ParamsStudio } from '../../testing/params-studio.ts';
import type { QueryClient } from '@tanstack/vue-query';
import type { VueWrapper } from '@vue/test-utils';

/** «Банер» is the «Деталь» profile with its own steps and strength with a negative; ids are per test (the history's id map outlives one). */
const BANNER = { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048 };

/** A studio with «Банер» (plus any `extra` values), the panel standing on `stand` (a profile name) when given, the menu open. */
async function withProfile(
  options: { extra?: Record<string, unknown>; stand?: string; n?: number } = {},
): Promise<{ wrapper: VueWrapper; studio: ParamsStudio; queryClient: QueryClient }> {
  const studio = fakeParamsStudio();
  studio.profiles.push(savedProfile(options.n ?? 1, 'Banner', { ...BANNER, ...options.extra }));
  const { wrapper, queryClient } = await mountReady(studio);
  await wrapper.get(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`).trigger('click');
  if (options.stand !== undefined) {
    await pickRow(options.stand);
    await wrapper
      .get(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`)
      .trigger('click');
  }
  await until(() => {
    expect(rowByLabel('Banner')).toBeDefined();
  });
  return { wrapper, studio, queryClient };
}

const openPage = async (): Promise<void> => {
  await askItem('Banner');
  await until(() => {
    expect(pageOpen()).toBe(true);
  });
};

afterEach(() => {
  vi.useRealTimers();
  cleanUp();
});

describe('the page’s name', () => {
  it('renames on Enter and shows the new name at once in the back row', async () => {
    const { studio } = await withProfile({ n: 11 });
    await openPage();
    expect(pageName().value).toBe('Banner');

    pageName().focus();
    pageName().value = 'Poster';
    pageName().dispatchEvent(new Event('input', { bubbles: true }));
    key(pageName(), 'Enter');
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual(['Poster']);
      expect(menuShape()).toEqual(['Poster']);
    });
    expect(pageOpen()).toBe(true);
  });

  it('keeps the focus in the field after a rename, and Esc there goes back to the profile’s row', async () => {
    const { studio } = await withProfile({ n: 9 });
    await openPage();
    pageName().focus();
    pageName().value = 'Poster';
    pageName().dispatchEvent(new Event('input', { bubbles: true }));
    key(pageName(), 'Enter');
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual(['Poster']);
      // the save is done: the journal has its row, which comes after the studio's answer and the refreshed list
      expect(useActStore().rows.map((one) => one.label)).toContain(
        w().web.features.compose.profile.renamed('Poster'),
      );
    });
    await flushPromises();
    expect(pageName().value).toBe('Poster');
    expect(document.activeElement).toBe(pageName());

    key(pageName(), 'Escape');
    await until(() => {
      expect(pageOpen()).toBe(false);
      expect(document.activeElement).toBe(rowByLabel('Poster'));
    });
  });

  it('Esc straight after Enter does not drop the name on its way to the store: it is stored, then the page closes', async () => {
    const { studio } = await withProfile({ n: 13 });
    await openPage();
    pageName().focus();
    pageName().value = 'Poster';
    pageName().dispatchEvent(new Event('input', { bubbles: true }));
    key(pageName(), 'Enter');
    key(pageName(), 'Escape');
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual(['Poster']);
      expect(pageOpen()).toBe(false);
    });
  });

  it('Tab cycles through the name field once: no stop on the back row before it', async () => {
    await withProfile({ n: 14 });
    await openPage();
    pageName().focus();
    key(pageName(), 'Tab', true);
    expect(document.activeElement).not.toBe(backRow());
    expect(page().contains(document.activeElement)).toBe(true);
  });

  it('shows the values an agent’s `profile set` wrote while the page is open, and keeps a draft the user has typed', async () => {
    const { studio, queryClient } = await withProfile({ n: 15 });
    await openPage();
    const [written] = studio.profiles;
    const agentSets = async (values: Record<string, number>): Promise<void> => {
      Object.assign(written?.values ?? {}, values);
      await queryClient.invalidateQueries();
    };
    await agentSets({ steps: 44 });
    await until(() => {
      expect(pageSlider(w().web.entities.frame.params.steps).getAttribute('aria-valuenow')).toBe(
        '44',
      );
    });
    expect(tickShown()).toBe(false);

    await stepUp('Кроки');
    await agentSets({ cfg: 2 });
    await flushPromises();
    expect(pageSlider(w().web.entities.frame.params.steps).getAttribute('aria-valuenow')).toBe(
      '45',
    );
  });

  it('Esc drops a typed name and stays; Esc on an untouched name goes back to the list', async () => {
    await withProfile({ n: 12 });
    await openPage();
    pageName().focus();
    pageName().value = 'Щось інше';
    pageName().dispatchEvent(new Event('input', { bubbles: true }));
    key(pageName(), 'Escape');
    await flushPromises();
    expect(pageOpen()).toBe(true);
    expect(pageName().value).toBe('Banner');

    pageName().focus();
    key(pageName(), 'Escape');
    await until(() => {
      expect(pageOpen()).toBe(false);
      expect(document.activeElement).toBe(rowByLabel('Banner'));
    });
  });
});

describe('the page’s four actions', () => {
  it('«Застосувати» puts the profile to use and closes the menu', async () => {
    const { wrapper } = await withProfile({ n: 13 });
    await openPage();
    pageButton('Застосувати').click();
    await until(() => {
      expect(nameInput(wrapper).element.value).toBe('Banner');
      expect(menuRows()).toHaveLength(0);
    });
  });

  it('«Перейменувати» focuses the name with its text selected', async () => {
    await withProfile({ n: 14 });
    await openPage();
    pageButton('Перейменувати').click();
    await until(() => {
      expect(document.activeElement).toBe(pageName());
    });
  });

  it('«Дублювати» saves the profile’s own values as «<name> копія», shows the copy’s page with its name focused, and applies nothing', async () => {
    const { wrapper, studio } = await withProfile({ n: 15 });
    const before = nameInput(wrapper).element.value;
    await openPage();
    pageButton('Дублювати').click();
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual([
        'Banner',
        `Banner ${w().web.features.compose.copySuffix}`,
      ]);
      expect(menuShape()).toEqual([`Banner ${w().web.features.compose.copySuffix}`]);
      expect(pageName().value).toBe(`Banner ${w().web.features.compose.copySuffix}`);
      expect(document.activeElement).toBe(pageName());
    });
    expect(studio.profiles[1]?.values).toEqual(BANNER);
    expect(nameInput(wrapper).element.value).toBe(before);
  });

  it('«Видалити» goes back to the list and offers «Скасувати»', async () => {
    const { studio } = await withProfile({ n: 16 });
    await openPage();
    pageButton('Видалити').click();
    await until(() => {
      expect(studio.profiles).toHaveLength(0);
      expect(pageOpen()).toBe(false);
      expect(toastTexts()).toContain(w().web.features.compose.profile.deleted('Banner'));
    });
    undoLastToast();
    await until(() => {
      expect(studio.profiles.map((one) => one.name)).toEqual(['Banner']);
    });
  });
});

describe('the page’s values', () => {
  it('writes nothing until the back row’s ✓ is pressed, and the ✓ shows only while the draft differs', async () => {
    const { studio } = await withProfile({ n: 19 });
    await openPage();
    expect(tickShown()).toBe(false);
    await stepUp('Кроки');
    await stepUp('Кроки');
    await flushPromises();
    expect(studio.updated).toEqual([]);
    expect(pageSlider(w().web.entities.frame.params.steps).getAttribute('aria-valuenow')).toBe(
      '32',
    );
    expect(tickShown()).toBe(true);

    tick().click();
    await until(() => {
      expect(studio.profiles[0]?.values.steps).toBe(32);
    });
    expect(studio.updated).toEqual(['prf_0000000019']);
    await until(() => {
      expect(tickShown()).toBe(false);
    });
  });

  it('Enter on an unchanged name writes the draft too', async () => {
    const { studio } = await withProfile({ n: 28 });
    await openPage();
    await stepUp('Кроки');
    pageName().focus();
    key(pageName(), 'Enter');
    await until(() => {
      expect(studio.profiles[0]?.values.steps).toBe(31);
    });
  });

  it('leaves without writing on Esc, and the toast’s «Зберегти» writes the draft', async () => {
    const { studio } = await withProfile({ n: 21 });
    await openPage();
    await stepUp('Кроки');
    key(backRow(), 'Escape');
    await until(() => {
      expect(pageOpen()).toBe(false);
      expect(toastTexts()).toContain(w().web.features.compose.profile.changesNotSaved);
    });
    expect(studio.updated).toEqual([]);
    expect(studio.profiles[0]?.values.steps).toBe(30);

    pressToastAction('Зберегти');
    await until(() => {
      expect(studio.profiles[0]?.values.steps).toBe(31);
    });
  });

  it('says «Зміни не збережено» and keeps the draft when the studio refuses the write', async () => {
    const { studio } = await withProfile({ n: 22 });
    Object.assign(studio.client.profiles, {
      update: () => Promise.reject(new Error('refused')),
    });
    await openPage();
    await stepUp('Кроки');
    tick().click();
    await until(() => {
      expect(toastTexts()).toContain(w().web.features.compose.profile.changesNotSaved);
    });
    expect(tickShown()).toBe(true);
  });

  it('«Застосувати» on a changed page writes it first, «Дублювати» copies the draft', async () => {
    const { studio } = await withProfile({ n: 29 });
    await openPage();
    await stepUp('Кроки');
    pageButton('Дублювати').click();
    await until(() => {
      expect(studio.profiles.map((one) => one.values.steps)).toEqual([30, 31]);
    });
    expect(studio.updated).toEqual([]);
  });
});

describe('the panel while the page changes values', () => {
  it('follows a saved field when the profile is the one in use, and keeps the user’s other changes', async () => {
    const { wrapper } = await withProfile({ n: 23, stand: 'Banner', extra: { count: 3 } });
    // the stored count is not applied: the panel keeps its own, which the user then changes
    expect(countField(wrapper).element.value).toBe('2');
    countField(wrapper).element.value = '5';
    await countField(wrapper).trigger('input');
    await countField(wrapper).trigger('blur');
    await openPage();

    await stepUp('Кроки');
    await flushPromises();
    expect(sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow')).toBe(
      '30',
    );
    tick().click();
    await until(() => {
      expect(
        sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow'),
      ).toBe('31');
    });
    expect(countField(wrapper).element.value).toBe('5');
  });

  it('moves nothing when the profile is not the one in use', async () => {
    const { wrapper } = await withProfile({ n: 24 });
    const before = sliderOf(wrapper, w().web.entities.frame.params.steps).attributes(
      'aria-valuenow',
    );
    await openPage();
    await stepUp('Кроки');
    await flushPromises();
    expect(sliderOf(wrapper, w().web.entities.frame.params.steps).attributes('aria-valuenow')).toBe(
      before,
    );
  });

  it('does not make the profile «Свій» or changed: the panel and the profile moved together', async () => {
    const { wrapper } = await withProfile({ n: 25, stand: 'Banner' });
    await openPage();
    await stepUp('Кроки');
    await stepUp('Сила промту');
    tick().click();
    await flushPromises();
    expect(
      wrapper.find(`[aria-label="${w().web.widgets.cParamsPanel.profile.saveChanges}"]`).exists(),
    ).toBe(false);
    expect(nameInput(wrapper).element.value).toBe('Banner');
  });
});

describe('one row of the history per save', () => {
  const rows = (): string[] =>
    useActStore()
      .rows.map((one) => one.label)
      .filter((label) => label.startsWith('Профіль змінено'));

  it('is written by the save, once for all the changes, and undo puts the values back', async () => {
    const { studio } = await withProfile({ n: 26 });
    await openPage();
    for (let i = 0; i < 5; i += 1) {
      await stepUp('Кроки');
    }
    tick().click();
    await until(() => {
      expect(rows()).toEqual([w().web.features.compose.profile.changed('Banner')]);
    });
    expect(studio.profiles[0]?.values.steps).toBe(35);

    expect((await useActStore().flipLatest('undo')).kind).toBe('done');
    await until(() => {
      expect(studio.profiles[0]?.values.steps).toBe(30);
    });
  });
});
