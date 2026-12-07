import { flushPromises } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';

import { fakeParamsStudio, savedProfile } from '../../testing/params-studio.ts';
import { until } from '../../testing/until.ts';
import { askItem, menuShape, pressKeyOn, rowByLabel, rowByValue } from './preset-menu-harness.ts';
import { cleanUp, mountReady, nameInput } from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';

afterEach(cleanUp);

const BANNER = { steps: 30, cfg: 1, cfgWithNegative: 3, longSide: 2048 };

/** The panel on its default profile with an own profile, «Банер», in the menu, which is open. */
async function withMenu() {
  const studio = fakeParamsStudio();
  studio.profiles.push(savedProfile(1, 'Banner', BANNER));
  const { wrapper } = await mountReady(studio);
  await wrapper.get('[aria-label="Профілі"]').trigger('click');
  await until(() => {
    expect(rowByLabel('Banner')).toBeDefined();
  });
  return { wrapper, studio };
}

const profileName = (wrapper: VueWrapper): string => nameInput(wrapper).element.value;
const pageOpen = (): boolean => document.body.querySelector('.c-profile-page') !== null;

describe('an own profile’s page opens by each door without applying the profile', () => {
  it('a right click (and a long press) on its row: the back row named for it, the page under it', async () => {
    const { wrapper } = await withMenu();
    const before = profileName(wrapper);

    await askItem('Banner');
    expect(menuShape()).toEqual(['Banner']);
    expect(pageOpen()).toBe(true);
    expect(profileName(wrapper)).toBe(before);
  });

  it('the row’s arrow', async () => {
    await withMenu();
    document.body.querySelector<HTMLElement>('.c-menu__trail[aria-label="Дії"]')?.click();
    await until(() => {
      expect(pageOpen()).toBe(true);
    });
  });

  it('→ on the focused row, and ← or Esc go back to the list with the focus on the profile’s row', async () => {
    await withMenu();
    pressKeyOn(rowByLabel('Banner'), 'ArrowRight');
    await until(() => {
      expect(pageOpen()).toBe(true);
    });

    pressKeyOn(rowByValue('back'), 'ArrowLeft');
    await until(() => {
      expect(pageOpen()).toBe(false);
      expect(document.activeElement).toBe(rowByLabel('Banner'));
    });

    pressKeyOn(rowByLabel('Banner'), 'ArrowRight');
    await until(() => {
      expect(pageOpen()).toBe(true);
    });
    pressKeyOn(rowByValue('back'), 'Escape');
    await until(() => {
      expect(pageOpen()).toBe(false);
      expect(document.activeElement).toBe(rowByLabel('Banner'));
    });
  });

  it('is not there for a built-in row: a right click opens nothing', async () => {
    await withMenu();
    const before = menuShape();
    rowByLabel('Деталь')?.dispatchEvent(
      new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
    );
    await flushPromises();
    expect(menuShape()).toEqual(before);
    expect(rowByValue('back')).toBeUndefined();
  });
});
