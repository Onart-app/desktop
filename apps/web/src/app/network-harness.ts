import { nextTick } from 'vue';

import { click } from './gallery-harness.ts';
export { escape, text, toasts } from './folders-harness.ts';
import { onPage, openSectionAt, useSectionHarness } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';

/** Registers the hooks every test of the «Мережа» section needs: the desktop width, this PC as the host, a clean page after. */
export const useNetworkHarness = (): void => {
  useSectionHarness();
};

/** The «Мережа» section, open and drawn, on `studio`. */
export const openNetwork = <S extends HarnessStudio>(studio: S): Promise<Mounted<S>> =>
  openSectionAt('/settings/network', 'settings-network', studio);

/** The port field's input. */
export const portInput = (): HTMLInputElement =>
  onPage('[data-testid="network-port"] input') as HTMLInputElement;

/** Types into the port field without leaving it; the page has drawn the typed text when it answers (a key press comes later than that). */
export const typePort = (value: string): Promise<HTMLInputElement> =>
  typeSettled(portInput(), value);

/** Types `value` into `input` without leaving it; the page has drawn the typed text when it answers. */
export async function typeSettled(
  input: HTMLInputElement,
  value: string,
): Promise<HTMLInputElement> {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  return input;
}

/** The parts of the facts line in a note (no-break spaces made plain). */
export const noteParts = (testid: string): string[] =>
  [...document.body.querySelectorAll(`[data-testid="${testid}"] [data-part]`)].map((part) =>
    part.textContent.trim().replaceAll(' ', ' '),
  );

/** The «Доступ з інших пристроїв» switch (`role="switch"`). */
const lanSwitch = (): HTMLElement => onPage('[data-testid="network-lan-switch"]');

/** The switch as `{ label: chosen }` (Вимкнено | Увімкнено), read from its `aria-checked`. */
export const switchState = (): Record<string, boolean> => {
  const on = lanSwitch().getAttribute('aria-checked') === 'true';
  return { Вимкнено: !on, Увімкнено: on };
};

/** Picks a state of the switch by its word: «Увімкнено» / «Вимкнено»; the state it already has is not pressed (nothing is sent). */
export function pickSwitch(label: string): void {
  if (switchState()[label] !== true) {
    click(lanSwitch());
  }
}
