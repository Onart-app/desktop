import { expect } from 'vitest';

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
    expect(find('[data-testid="app-autostart"]')).not.toBeNull();
  });
  return m;
}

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
