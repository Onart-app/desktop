import { afterEach, vi } from 'vitest';

import { click } from './gallery-harness.ts';
export { enter, escape, text, toasts } from './folders-harness.ts';
import { typeSettled, useNetworkHarness } from './network-harness.ts';
import { onPage, openSectionAt } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';

/** Registers the hooks every test of the «Агент» section needs: those of the «Мережа» section's (the desktop width, this PC as the host, a clean page after) and clean mocks. */
export function useAgentHarness(): void {
  useNetworkHarness();
  afterEach(() => {
    vi.restoreAllMocks();
  });
}

/** The «Агент» section, open and drawn, on `studio`. */
export const openAgent = <S extends HarnessStudio>(studio: S): Promise<Mounted<S>> =>
  openSectionAt('/settings/agent', 'settings-agent', studio);

/** The port field's input. */
export const agentPortInput = (): HTMLInputElement =>
  onPage('[data-testid="agent-port"] input') as HTMLInputElement;

/** The MCP switch as `{ label: chosen }` (Вимкнено | Увімкнено), read from its `aria-checked`. */
export const agentSwitchState = (): Record<string, boolean> => {
  const on = onPage('[data-testid="agent-switch-control"]').getAttribute('aria-checked') === 'true';
  return { Вимкнено: !on, Увімкнено: on };
};

/** Picks a state of the MCP switch by its word; the state it already has is not pressed, so nothing is sent. */
export function pickAgentSwitch(label: string): void {
  if (agentSwitchState()[label] !== true) {
    click(onPage('[data-testid="agent-switch-control"]'));
  }
}

/** The state beside the switch, as its facts, or an empty list when nothing is drawn. */
export const stateParts = (): string[] =>
  [...document.body.querySelectorAll('[data-testid="agent-state"] [data-part]')].map((part) =>
    part.textContent.trim(),
  );

/** The log's rows as `[time, agent, door, action, outcome]` texts. */
export const logRows = (): string[][] =>
  [...document.body.querySelectorAll('[data-testid="agent-call"]')].map((row) =>
    [...row.children].map((cell) => cell.textContent.trim()),
  );

/** Types into the port field without leaving it. */
export const typeAgentPort = (value: string): Promise<HTMLInputElement> =>
  typeSettled(agentPortInput(), value);

/** The «Обслуговування» switch is lit, read from its `aria-checked`. */
export const maintenanceOn = (): boolean =>
  onPage('[data-testid="agent-maintenance-switch-control"]').getAttribute('aria-checked') ===
  'true';

/** Presses the «Обслуговування» switch. */
export const pressMaintenance = (): void => {
  click(onPage('[data-testid="agent-maintenance-switch-control"]'));
};

/** The user's message field, or null while the switch is off (the field is not drawn). */
export const maintenanceInput = (): HTMLInputElement | null =>
  document.body.querySelector('[data-testid="agent-maintenance-message"] input');

/** Types into the user's message field without leaving it. */
export const typeMaintenance = (value: string): Promise<HTMLInputElement> => {
  const input = maintenanceInput();
  if (input === null) {
    throw new Error('the message field is not drawn');
  }
  return typeSettled(input, value);
};
