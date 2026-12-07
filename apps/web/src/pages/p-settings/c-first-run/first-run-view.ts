import { CLOUD_SECTION } from '../../../entities/local-models/index.ts';
import { w } from '../../../shared/i18n/index.ts';

import engine from './pictures/engine.svg';
import models from './pictures/models.svg';
import agents from './pictures/agents.svg';

import type { WizardStep } from '../../../entities/environment/index.ts';

/** The picture each step opens on: drawn for the app and shipped with it, so none is fetched from outside. */
const PICTURES: Readonly<Record<WizardStep, string>> = { engine, models, agents };

/** The picture of one screen of the first-run window. */
export const firstRunPicture = (step: WizardStep): string => PICTURES[step];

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

/** The doors into the settings that the models' screen lists: the section each opens, by its own name (read live, in the language now). */
export const MODEL_DOORS: readonly { section: string; title: string }[] = [
  {
    section: 'models',
    get title() {
      return w().common.sectionImageModels;
    },
  },
  {
    section: 'llm',
    get title() {
      return w().common.sectionAssistant;
    },
  },
  {
    section: CLOUD_SECTION,
    get title() {
      return w().common.sectionCloudModels;
    },
  },
];
