/** Helpers of the bookmark menu's tests, shared by their test files. */
import { expect } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { menuRows } from './test-harness.ts';

import type { VueWrapper } from '@vue/test-utils';
import { until } from '../../testing/until.ts';

/** Which field's bookmark: the prompt's or the negative's. */
export type PresetField = 'prompt' | 'negative';

/** What a row says: its label, or the text of the name field that stands for it (an own profile's back row). */
const labelOf = (row: HTMLElement): string =>
  row.querySelector('.c-menu__label')?.textContent ??
  row.querySelector<HTMLInputElement>('.c-name-field__input')?.value ??
  '';

/** The labels of the open menu's rows, dividers as `—`. */
export const menuShape = (): string[] =>
  [...document.body.querySelectorAll<HTMLElement>('.c-menu__item, .c-menu__sep')].map((one) =>
    one.classList.contains('c-menu__item') ? labelOf(one) : '—',
  );

/** The bookmark button of a field (its accessible name says what it opens). */
const bookmarkOf = (wrapper: VueWrapper, field: PresetField = 'prompt'): HTMLElement =>
  wrapper.get<HTMLElement>(`[aria-label="${w().web.widgets.cParamsPanel.presets.label[field]}"]`)
    .element;

/** Presses the bookmark and waits for its menu. */
export async function openBookmark(
  wrapper: VueWrapper,
  field: PresetField = 'prompt',
): Promise<void> {
  bookmarkOf(wrapper, field).click();
  await until(() => {
    expect(menuRows().length).toBeGreaterThan(0);
  });
}

/** The row with this label (a name being typed has no label: use `rowByValue`). */
export const rowByLabel = (label: string): HTMLElement | undefined =>
  menuRows().find((one) => labelOf(one) === label);

/** The row with this value (`save`, `back`, `item:<id>`…). */
export const rowByValue = (value: string): HTMLElement | undefined =>
  menuRows().find((one) => one.dataset.menuValue === value);

/** The saved rows of the open list, in order (labels; the row being renamed reads as its field's text). */
export const savedLabels = (): string[] =>
  menuRows()
    .filter((one) => one.dataset.menuValue?.startsWith('item:') === true)
    .map(
      (one) =>
        one.querySelector('.c-menu__label')?.textContent ??
        one.querySelector<HTMLInputElement>('input')?.value ??
        '',
    );

/** Right-clicks the saved row with this label and waits for its own actions (the back row leads them). */
export async function askItem(label: string): Promise<void> {
  rowByLabel(label)?.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 40 }),
  );
  await until(() => {
    const back = rowByValue('back');
    expect(back === undefined ? undefined : labelOf(back)).toBe(label);
  });
}

/** Deletes an own profile as the user does: the profile menu, the profile's own actions, «Видалити». */
export async function deleteProfileInMenu(wrapper: VueWrapper, name: string): Promise<void> {
  await wrapper.get(`[aria-label="${w().web.widgets.cParamsPanel.profile.menu}"]`).trigger('click');
  await until(() => {
    expect(rowByLabel(name)).toBeDefined();
  });
  await askItem(name);
  document.body
    .querySelector<HTMLElement>(`.c-profile-page__actions [aria-label="${w().common.delete}"]`)
    ?.click();
}

/** Focuses a row and sends it a key, as the keyboard does. */
export function pressKeyOn(row: HTMLElement | undefined, key: string): void {
  row?.focus();
  row?.dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }),
  );
}

/** Presses Esc on the open menu once, as a key on the menu itself does (in a deeper view it steps up one level). */
export function pressEscape(): void {
  document.body
    .querySelector('.c-menu')
    ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
}

/** Closes the open menu with Esc, as many times as its views are deep. */
export async function closeMenu(): Promise<void> {
  await until(() => {
    pressEscape();
    expect(menuRows()).toHaveLength(0);
  });
}
