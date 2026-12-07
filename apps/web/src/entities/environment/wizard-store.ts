import { defineStore } from 'pinia';
import { computed, ref } from 'vue';

import { WIZARD_SEEN_KEY } from '../../shared/lib/index.ts';

/** The first-run window's screens in order: the engine, the models, the agents. */
export const WIZARD_STEPS = ['engine', 'models', 'agents'] as const;
/** One screen of the first-run window. */
export type WizardStep = (typeof WIZARD_STEPS)[number];

/** Whether the first-run window was finished or dismissed for good in this browser profile. */
export function wizardSeen(): boolean {
  try {
    return localStorage.getItem(WIZARD_SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

function markWizardSeen(): void {
  try {
    localStorage.setItem(WIZARD_SEEN_KEY, '1');
  } catch {
    // a profile that keeps nothing sees the window again; harmless
  }
}

/**
 * The first-run window's state (UI state): the screen on show, or none while it is closed. The app root draws the window while
 * a screen is set; `next` walks the screens and the last one finishes, `dismiss` («Не показувати») closes it for good, `later`
 * (Esc, the backdrop) closes it for now: it returns on the next start while no engine is installed; `back` returns to the screen before. The empty gallery's
 * «Завантажити рушій» opens it on the engine screen.
 */
export const useWizardStore = defineStore('environment-wizard', () => {
  const step = ref<WizardStep | null>(null);
  const open = computed(() => step.value !== null);

  /** Opens the window on `at` (the engine screen by default). */
  function show(at: WizardStep = 'engine'): void {
    step.value = at;
  }

  /** The next screen; after the last the window is done. */
  function next(): void {
    const at = step.value === null ? -1 : WIZARD_STEPS.indexOf(step.value);
    const following = WIZARD_STEPS[at + 1];
    if (following === undefined) {
      dismiss();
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

  /** Closes the window and marks it done: it never returns in this browser profile. */
  function dismiss(): void {
    markWizardSeen();
    step.value = null;
  }

  /** Closes the window for now. */
  function later(): void {
    step.value = null;
  }

  return { step, open, show, next, back, dismiss, later };
});
