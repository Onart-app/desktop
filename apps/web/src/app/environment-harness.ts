import { expect } from 'vitest';

import { w } from '../shared/i18n/index.ts';
import { until } from '../testing/until.ts';
import { find, onPage, openSectionAt, useSectionHarness } from './settings-harness.ts';

import type { HarnessStudio, Mounted } from './settings-harness.ts';
import type { EnvironmentStatus, HardwareSummary } from '@onart/contracts';

const LOCK = 'a'.repeat(64);
/** An installed environment. */
export const INSTALLED: EnvironmentStatus = { state: 'installed', version: 'v0.40.0', lock: LOCK };
/** An installed environment whose lock is behind the shipped one. */
export const NEEDS_SYNC: EnvironmentStatus = {
  state: 'needs-sync',
  version: 'v0.40.0',
  lock: LOCK,
  shippedLock: 'b'.repeat(64),
};
/** The `localStorage` key the first-run wizard marks itself seen with. */
export const WIZARD_KEY = 'onart.environment-wizard-seen';

/** Registers the hooks every test of the section needs: a profile that has seen the wizard (only its tests clear that), the desktop width, a clean page after. */
export function useEnvironmentHarness(): void {
  useSectionHarness({
    before: () => {
      // a profile that has seen the wizard: only the tests about the wizard clear this
      localStorage.setItem(WIZARD_KEY, '1');
    },
  });
}

/** The engine's state, open and drawn in «Застосунок» › «Теки» by «Рушій», on `studio`. */
export const openEnvironmentSection = <S extends HarnessStudio>(studio: S): Promise<Mounted<S>> =>
  openSectionAt('/settings/engine', 'settings-environment', studio);

/** The trimmed text of the element on the page. */
export const text = (selector: string): string => onPage(selector).textContent.trim();
/** The `data-state` of the section: `not-installed`, `installing`, … */
export const state = (): string | undefined =>
  find('[data-testid="settings-environment"]')?.getAttribute('data-state') ?? undefined;
/** Waits until the section is in `expected`. */
export const inState = (expected: string): Promise<void> =>
  until(() => {
    expect(state()).toBe(expected);
  });
/** The section's primary button. */
export const action = (): HTMLButtonElement =>
  onPage('[data-testid="env-action"]') as HTMLButtonElement;
/** The text of every toast on screen. */
export const toasts = (): string[] =>
  [...document.body.querySelectorAll('.c-toast')].map((toast) => toast.textContent.trim());
/** The toast whose text contains `words`. */
export const toastWith = (words: string): HTMLElement => {
  const found = [...document.body.querySelectorAll<HTMLElement>('.c-toast')].find((toast) =>
    toast.textContent.includes(words),
  );
  if (found === undefined) {
    throw new Error(`no toast «${words}»`);
  }
  return found;
};

/** The action button of the toast that says `words` (its undo). */
export const toastButton = (words: string): HTMLElement => {
  const button = toastWith(words).querySelector<HTMLElement>('button');
  if (button === null) {
    throw new Error(`the toast «${words}» has no button`);
  }
  return button;
};

/** Whether a toast on screen starts with `word`. */
export const toastStarts = (word: string): boolean =>
  toasts().some((toast) => toast.startsWith(word));
/** The words of the first-run window's steps. */
export const firstRunSteps = () => w().web.pages.pSettings.firstRun.steps;
/** The title the first-run window shows, when it is open. */
export const firstRunTitle = (): string | undefined =>
  find('[data-testid="first-run-title"]')?.textContent;
/** What the studio says when a ComfyUI model is sent with no engine installed. */
export const engineMissing = (): string => w().web.shared.lib.engineWords.engineMissing;
/** A PC with no video card. */
export const NO_CARD: HardwareSummary = {
  build: 'cpu',
  tier: 'none',
  budgetMb: null,
  device: null,
  warnings: [],
};
/** Waits until the first-run window is on screen. */
export const wizardReady = (): Promise<void> =>
  until(() => {
    expect(find('[data-testid="first-run-box"]')).not.toBeNull();
  });
