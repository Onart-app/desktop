import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import { WIZARD_SEEN_KEY } from '../../shared/lib/index.ts';

/** The first-run window's screens in order: this PC, the servers, the agents. */
export const WIZARD_STEPS = ['local', 'servers', 'agents'] as const;
/** One screen of the first-run window. */
export type WizardStep = (typeof WIZARD_STEPS)[number];

/** The `localStorage` key of the screen the window was closed on «for now» (Esc, the backdrop), so the next start opens there. */
const WIZARD_STEP_KEY = 'onart.environment-wizard-step';

/** Whether the first-run window was finished or dismissed for good in this browser profile. */
export function wizardSeen(): boolean {
  try {
    return localStorage.getItem(WIZARD_SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

/** The screen the window was closed on for now in this browser profile, or null when it was not closed so (or was ended for good). */
export function wizardResumeStep(): WizardStep | null {
  try {
    const kept = localStorage.getItem(WIZARD_STEP_KEY);
    return WIZARD_STEPS.find((step) => step === kept) ?? null;
  } catch {
    return null;
  }
}

function keepStep(step: WizardStep | null): void {
  try {
    if (step === null) {
      localStorage.removeItem(WIZARD_STEP_KEY);
    } else {
      localStorage.setItem(WIZARD_STEP_KEY, step);
    }
  } catch {
    // a profile that keeps nothing opens the window on its first screen again; harmless
  }
}

/** How the first-run window stands in this browser profile: finished to its last screen, closed for good before it, or not ended (not opened yet, or closed for now). */
export type WizardRecord = 'done' | 'skipped' | 'pending';

/** What the profile's note says of the first-run window; a note of an older kind (it did not tell how the window ended) reads as done. */
export function wizardRecord(): WizardRecord {
  try {
    const kept = localStorage.getItem(WIZARD_SEEN_KEY);
    return kept === null ? 'pending' : kept === 'skipped' ? 'skipped' : 'done';
  } catch {
    return 'pending';
  }
}

function markWizardSeen(how: Exclude<WizardRecord, 'pending'>): void {
  try {
    localStorage.setItem(WIZARD_SEEN_KEY, how);
  } catch {
    // a profile that keeps nothing sees the window again; harmless
  }
  keepStep(null);
}

/**
 * The first-run window's state (UI state): the screen on show, or none while it is closed. The app root draws the window while
 * a screen is set; `next` walks the screens and the last one finishes, `dismiss` («Не показувати») closes it for good, `later`
 * (Esc, the backdrop) closes it for now and keeps the screen it was on, which the next start opens again (`wizardResumeStep`);
 * `back` returns to the screen before. The empty gallery's «Завантажити рушій» opens it on the first screen.
 */
export const useWizardStore = defineStore('environment-wizard', () => {
  const step = ref<WizardStep | null>(null);
  const open = computed(() => step.value !== null);

  /** Opens the window on `at` (this PC's screen by default). */
  function show(at: WizardStep = 'local'): void {
    step.value = at;
  }

  /** The next screen; after the last the window is done. */
  function next(): void {
    const at = step.value === null ? -1 : WIZARD_STEPS.indexOf(step.value);
    const following = WIZARD_STEPS[at + 1];
    if (following === undefined) {
      markWizardSeen('done');
      step.value = null;
    } else {
      step.value = following;
    }
  }

  /** The screen before the current one; the first screen has none before it and stays. */
  function back(): void {
    const at = step.value === null ? -1 : WIZARD_STEPS.indexOf(step.value);
    const before = WIZARD_STEPS[at - 1];
    if (before !== undefined) {
      step.value = before;
    }
  }

  /** Closes the window before its end and marks it skipped: it never returns by itself in this browser profile. */
  function dismiss(): void {
    markWizardSeen('skipped');
    step.value = null;
  }

  /** Closes the window for now, keeping the screen it was on for the next start. */
  function later(): void {
    keepStep(step.value);
    step.value = null;
  }

  return { step, open, show, next, back, dismiss, later };
});
