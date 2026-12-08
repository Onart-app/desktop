import { w } from '../../../shared/i18n/index.ts';

import type { WizardStep } from '../../../entities/environment/index.ts';

/** The heading of one screen of the first-run window. */
export function firstRunTitle(step: WizardStep): string {
  return w().web.pages.pSettings.firstRun.steps[step].title;
}

/** The one line under the heading that says what the screen does. */
export function firstRunLine(step: WizardStep): string {
  return w().web.pages.pSettings.firstRun.steps[step].line;
}

/** The name of a step in the strip. */
export function firstRunStepName(step: WizardStep): string {
  return w().web.pages.pSettings.firstRun.steps[step].name;
}
