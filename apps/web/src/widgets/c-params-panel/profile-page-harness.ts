/** Helpers of the own-profile page's tests (the page under the menu's back row), shared by their test files. */
import { nextTick } from 'vue';

import { rowByValue } from './preset-menu-harness.ts';

/** The open profile page; throws when there is none. */
export const page = (): HTMLElement => {
  const found = document.body.querySelector<HTMLElement>('.c-profile-page');
  if (found === null) {
    throw new Error('no profile page');
  }
  return found;
};

/** Whether the profile page is open. */
export const pageOpen = (): boolean => document.body.querySelector('.c-profile-page') !== null;

const control = (selector: string): HTMLElement => {
  const found = page().querySelector<HTMLElement>(selector);
  if (found === null) {
    throw new Error(`no ${selector} on the page`);
  }
  return found;
};

/** The slider of the page labelled `label`. */
export const pageSlider = (label: string): HTMLElement =>
  control(`[role="slider"][aria-label="${label}"]`);

/** One of the page's four action buttons, by its label. */
export const pageButton = (label: string): HTMLElement =>
  control(`.c-profile-page__actions button[aria-label="${label}"]`);

/** The menu's back row, which Esc and ← reach from a control of the page. */
export const backRow = (): HTMLElement => {
  const found = rowByValue('back');
  if (found === undefined) {
    throw new Error('no back row');
  }
  return found;
};

/** The name field of the back row (the page's name is the row's own, [← · name · ✓]). */
export const pageName = (): HTMLInputElement => {
  const found = backRow().querySelector<HTMLInputElement>('.c-name-field__input');
  if (found === null) {
    throw new Error('no name field in the back row');
  }
  return found;
};

/** The back row's ✓ (it stands in the row always and shows while something waits for a save). */
export const tick = (): HTMLElement => {
  const found = backRow().querySelector<HTMLElement>('.c-name-field__check');
  if (found === null) {
    throw new Error('no ✓ in the back row');
  }
  return found;
};

/** Whether the back row's ✓ shows. */
export const tickShown = (): boolean => tick().getAttribute('aria-hidden') === null;

/** Presses `name` (a key value) on `target`, with Shift held when asked. */
export const key = (target: Element, name: string, shiftKey = false): void => {
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: name,
      code: name,
      shiftKey,
      bubbles: true,
      cancelable: true,
    }),
  );
};

/** Moves the page's slider `label` one step up. */
export const stepUp = async (label: string): Promise<void> => {
  key(pageSlider(label), 'ArrowRight');
  await nextTick();
};
