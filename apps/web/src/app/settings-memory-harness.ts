import { expect } from 'vitest';

import { until } from '../testing/until.ts';
import { find, onPage, openApp, settingsReady } from './settings-harness.ts';

import type { HarnessStudio } from './settings-harness.ts';

/** The settings window on «Локальний рушій», open and drawn on `studio`. */
export const openMemory = async <S extends HarnessStudio>(studio: S) => {
  const m = await openApp('/settings/engine', studio);
  await settingsReady();
  await until(() => {
    expect(find('[data-testid="settings-memory"]')).not.toBeNull();
  });
  return m;
};

/** The slider of an idle cell. */
export const idleSlider = (testid: string): HTMLElement => onPage(`[data-testid="${testid}"]`);

/** A key pressed on an element. */
export const press = (element: HTMLElement, key: string): void => {
  element.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true }));
};
