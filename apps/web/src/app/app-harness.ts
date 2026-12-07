import { expect } from 'vitest';
import { nextTick } from 'vue';

import { until } from '../testing/until.ts';
import { click } from './gallery-harness.ts';
import { find, onPage, openSectionAt } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';

/** The hooks every test of the «Застосунок» section needs: the desktop width, no bridge, a clean page after (the same as «Теки»). */
export { useFoldersHarness as useAppHarness } from './folders-harness.ts';

/** The «Застосунок» section, open and drawn, on `studio` (install the shell first). */
export async function openAppSection<S extends HarnessStudio>(studio: S): Promise<Mounted<S>> {
  const m = await openSectionAt('/settings/app', 'settings-app', studio);
  // the shell's cells are drawn once the bridge has answered
  await until(() => {
    expect(
      find('[data-testid="app-data-field"]') ?? find('[data-testid="app-autostart"]'),
    ).not.toBeNull();
  });
  return m;
}

/** The input of the data folder's field. */
export const dataInput = (): HTMLInputElement =>
  onPage('[data-testid="app-data-field"] input') as HTMLInputElement;

/** Types into the data folder's field without leaving it; the page has drawn the text when it answers. */
export async function typeData(value: string): Promise<HTMLInputElement> {
  const input = dataInput();
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  return input;
}

/** Presses Enter in the field the way the browser sends it. */
export const pressEnter = (input: HTMLInputElement): void => {
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
};

/** The trimmed text of the note on or under the data row, with no-break spaces made plain. */
export const dataNoteText = (): string =>
  (find('[data-testid="app-data-note"]')?.textContent ?? '')
    .replaceAll('\u00a0', ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Waits until the note on or under the data row contains `words`. */
export const noteHas = (words: string): Promise<void> =>
  until(() => {
    expect(dataNoteText()).toContain(words);
  });

/** Clicks a button of the section by its test id. */
export const pressTestId = (testid: string): void => {
  click(onPage(`[data-testid="${testid}"]`));
};

/** The autostart switch (`role="switch"`). */
const autostartSwitch = (): HTMLElement => onPage('[data-testid="app-autostart-switch"]');

/** The autostart switch as `{ label: chosen }` (Вимкнено | Увімкнено), read from its `aria-checked`. */
export const autostartState = (): Record<string, boolean> => {
  const on = autostartSwitch().getAttribute('aria-checked') === 'true';
  return { Вимкнено: !on, Увімкнено: on };
};

/** Picks a state of the autostart switch by its word; the state it already has is not pressed, so nothing is sent. */
export function pickAutostart(label: string): void {
  if (autostartState()[label] !== true) {
    click(autostartSwitch());
  }
}
