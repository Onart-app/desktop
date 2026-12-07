import { expect } from 'vitest';

import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, openSectionAt, useSectionHarness } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';

/** Registers the hooks every test of the «Теки» section needs: the desktop width, no bridge, a clean page after. */
export function useFoldersHarness(): void {
  useSectionHarness({
    after: () => {
      Reflect.deleteProperty(window, 'onartShell');
    },
  });
}

/**
 * The folders of a section, open and drawn, on `studio`: the gallery's in «Застосунок» (`app`, the default), the models' and the engine's in the
 * engine block of «Локальний рушій» (`engine`).
 */
export async function openFolders<S extends HarnessStudio>(
  studio: S,
  section: 'app' | 'engine' = 'app',
): Promise<Mounted<S>> {
  const m = await openSectionAt(`/settings/${section}`, 'settings-folders', studio);
  await until(() => {
    expect(
      find(`[data-testid="folder-${section === 'app' ? 'gallery' : 'models'}"]`),
    ).not.toBeNull();
  });
  return m;
}

/** The trimmed text of the element on the page, with no-break spaces made plain. */
export const text = (selector: string): string =>
  onPage(selector).textContent.trim().replaceAll(' ', ' ').replace(/\s+/g, ' ');

/** The input of a folder's field. */
export const field = (key: string): HTMLInputElement =>
  onPage(`[data-testid="folder-${key}-field"] input`) as HTMLInputElement;

/** Types into a folder's field without leaving it. */
export function typeIn(key: string, value: string): HTMLInputElement {
  const input = field(key);
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return input;
}

/** Types into a folder's field and leaves it, as the user does. */
export function typeAndLeave(key: string, value: string): void {
  typeIn(key, value).blur();
}

/** Waits until a folder's ask («Перенести» or «Використати нову теку») is open. */
export const choiceOpen = (): Promise<void> =>
  until(() => {
    expect(find('[data-testid="folder-choice"]')).not.toBeNull();
  });

/** Answers the open ask with «Використати нову теку». */
export async function useNewFolder(): Promise<void> {
  await choiceOpen();
  click(onPage('[data-testid="folder-only-new"]'));
}

/** Presses Enter in a field the way the browser sends it. */
export const enter = (input: HTMLInputElement): void => {
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
};

/** Presses Esc on an element; answers the event so a test can read `defaultPrevented`. */
export function escape(target: Element = document.body): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    code: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

/** What a folder's row says besides its path (on the label line or under the value; one state at a time): the text, or '' when it says nothing and no area is drawn. */
export const notes = (key: string): string =>
  find(`[data-testid="folder-${key}"] [data-testid="folder-notes"]`) === null
    ? ''
    : text(`[data-testid="folder-${key}"] [data-testid="folder-notes"]`);

/** Waits until the notes of a row contain `words`. */
export const notesHave = (key: string, words: string): Promise<void> =>
  until(() => {
    expect(notes(key)).toContain(words);
  });

/** The text of every toast on screen. */
export const toasts = (): string[] =>
  [...document.body.querySelectorAll('.c-toast')].map((toast) => toast.textContent.trim());

/** The undo button of the toast that says `words`. */
export function toastUndo(words: string): HTMLElement {
  const toast = [...document.body.querySelectorAll<HTMLElement>('.c-toast')].find((one) =>
    one.textContent.includes(words),
  );
  const button = toast?.querySelector<HTMLElement>('button');
  if (button === undefined || button === null) {
    throw new Error(`no toast «${words}» with a button`);
  }
  return button;
}

/** Clicks a button of the section by its test id. */
export const pressButton = (testid: string): void => {
  click(onPage(`[data-testid="${testid}"]`));
};

/** Exposes a shell bridge whose folder dialog answers each call with the next of `answers`. */
export function installPicker(answers: (string | null)[]): string[] {
  const asked: string[] = [];
  Reflect.set(window, 'onartShell', {
    startDrag: () => Promise.resolve({ ok: true }),
    reveal: () => Promise.resolve({ ok: true }),
    pickFolder: (purpose: string) => {
      asked.push(purpose);
      return Promise.resolve(answers.shift() ?? null);
    },
  });
  return asked;
}
