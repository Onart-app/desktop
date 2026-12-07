import { beforeEach, expect, vi } from 'vitest';
import { nextTick } from 'vue';

import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, openApp, settingsReady, useSectionHarness } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';

/** The section's root. */
const SECTION = '[data-testid="settings-loras"]';

/** Registers the hooks every test of a catalog section («LoRA», «Асистент») needs: the desktop width on the PC's address, a clean page after. */
export function useCatalogHarness(): void {
  useSectionHarness({
    after: () => {
      vi.useRealTimers();
    },
  });
}

/** A catalog section (`selector` is its root), open at `path` and drawn, on `studio`. */
export async function openCatalog<S extends HarnessStudio>(
  studio: S,
  path: string,
  selector: string,
): Promise<Mounted<S>> {
  const m = await openApp(path, studio);
  await settingsReady();
  await until(() => {
    expect(find(selector)).not.toBeNull();
  });
  return m;
}

/** Registers the hooks every test of the «LoRA» section needs: the catalog's, and the filters' start. */
export function useLorasHarness(): void {
  useCatalogHarness();
  // The 18+ field rests at «Без 18+»; these tests read the whole list, so they start with every field at its default (the saved choice is `{}`).
  beforeEach(() => {
    localStorage.setItem('onart.lora-hub.filters', '{}');
  });
}

/** The «LoRA» section, open and drawn, on `studio`. */
export const openLoras = <S extends HarnessStudio>(
  studio: S,
  path = '/settings/loras',
): Promise<Mounted<S>> => openCatalog(studio, path, SECTION);

/** The repo whose detail is open, or `''`. */
export const detailOf = (): string | undefined => find(SECTION)?.dataset.detail;

/** The trimmed text of the element on the page. */
export const textAt = (selector: string): string => onPage(selector).textContent.trim();
/** The facts of a `c-facts` line, one string per part. */
export const parts = (selector: ParentNode | string): string[] =>
  [
    ...(typeof selector === 'string' ? onPage(selector) : selector).querySelectorAll('[data-part]'),
  ].map((part) => part.textContent.trim());

/** The row of one repo in the Hugging Face list. */
export const rowOf = (repo: string): HTMLElement => onPage(`[data-testid="lora-row-${repo}"]`);
/** The repos of the list, in the order drawn. */
const repos = (): string[] =>
  [...document.body.querySelectorAll<HTMLElement>('[data-testid="lora-name"]')].map(
    (name) => name.dataset.loraRow ?? '',
  );
/** Waits until the list has drawn `count` rows. */
export const rowsDrawn = (count: number): Promise<void> =>
  until(() => {
    expect(repos()).toHaveLength(count);
  });
/** The word of a row's state («у черзі», «42%», «не вдалося»). */
export const wordOf = (repo: string): string =>
  rowOf(repo).querySelector('[data-testid="lora-word"]')?.textContent.trim() ?? '';
/** A button inside a row, by its test id; a failure when the row has none. */
export function needIn(repo: string, id: string): HTMLElement {
  const found = inRow(repo, id);
  if (found === null) {
    throw new Error(`the row of ${repo} has no ${id}`);
  }
  return found;
}
/** A button or mark inside a row, by its test id, or null. */
export const inRow = (repo: string, id: string): HTMLElement | null =>
  rowOf(repo).querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** Waits until the detail of `repo` has its data: the status row stands (a LoRA of one file has no «Файли» block). */
export const detailReady = (): Promise<void> =>
  until(() => {
    expect(find('[data-testid="lora-detail"]')).not.toBeNull();
    expect(find('[data-testid="lora-installed-row"]')).not.toBeNull();
  });
/** A key press on `target` (default: the focused element, else the page): bubbling and cancelable, as the browser sends it. */
export function pressKey(
  key: string,
  target: Element | null = document.activeElement,
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    code: key,
    bubbles: true,
    cancelable: true,
  });
  (target ?? document.body).dispatchEvent(event);
  return event;
}

/** Presses Enter on `input`, which must hold the focus: a field whose page was redrawn under it fails here, loudly, and not as a save that never came. */
export function enterOn(input: HTMLInputElement): void {
  expect(document.activeElement).toBe(input);
  pressKey('Enter', input);
}

/** Opens the select cell `testId` and picks the menu row that says `label`. */
export async function pickFrom(testId: string, label: string): Promise<void> {
  click(onPage(`[data-testid="${testId}"]`));
  const row = await until(() => {
    const found = [...document.body.querySelectorAll<HTMLElement>('.c-menu__item')].find(
      (item) => item.textContent.trim() === label,
    );
    if (found === undefined) {
      throw new Error(`no menu row «${label}»`);
    }
    return found;
  });
  click(row);
}

/** The value a select cell shows. */
export const cellValue = (testId: string): string =>
  onPage(`[data-testid="${testId}"]`).querySelector('.c-cell-select__value')?.textContent.trim() ??
  '';

/** The words field of an installed file, on the LoRA's page (the input inside it). */
export function wordsField(name: string): HTMLInputElement {
  // a catalog name holds backslashes, which a selector would read as escapes
  const input = onPage(`[data-testid="lora-words-${name.replaceAll('\\', '\\\\')}"]`).querySelector(
    'input',
  );
  if (input === null) {
    throw new Error(`${name} has no field`);
  }
  return input;
}

/** Waits until the page of a file the hub does not know has its settings toggle, behind which are its words fields (it has no «Файли»). */
export const localPageReady = (): Promise<void> =>
  until(() => {
    expect(find('[data-testid="lora-configure"]')).not.toBeNull();
  });

/** Types `value` into an input, as a keyboard does, and waits until the field has taken the text in (a key press comes a tick later). */
export async function type(input: HTMLInputElement, value: string): Promise<void> {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}
