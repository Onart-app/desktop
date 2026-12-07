/**
 * The `prompts` section of `config.json`: named prompt profiles (the assistant's texts, the area kinds' ready texts, the picture
 * switches and the area routes, only what departs from the shipped state) and which profile each workspace and the anonymous session
 * use. Pure: the settings store (`settings.ts`) calls it under its one write path.
 */
import { ANONYMOUS_PROMPTS_KEY, PromptsSettingsSchema } from '@onart/contracts';
import {
  applyPromptsPatch,
  promptSeesPictures,
  promptSetOf,
  promptTextsInForce,
} from '@onart/core';

import type { Stores } from './stores.ts';
import type {
  ProjectId,
  PromptMode,
  PromptsSettings,
  PromptsSettingsPatch,
  PromptTexts,
  PromptTextsInput,
  PromptWorkspaceKey,
} from '@onart/contracts';

/** What the prompts section reads from a config: its `prompts` section. */
export interface PromptsView {
  prompts?: PromptsSettings | undefined;
}

/** The texts in force of a profile (`settings.prompts`); see `promptTextsInForce`. */
export const promptTextsOf = (view: PromptsView, input?: PromptTextsInput): PromptTexts =>
  promptTextsInForce(view.prompts, input);

type ProjectStores = Pick<Stores, 'projects' | 'workspaces'>;

/** The key a project's calls use in the mapping: its workspace's id, `anonymous` for the anonymous session's, none for no project. */
const promptKeyOfProject =
  (stores: ProjectStores) =>
  (projectId?: ProjectId): PromptWorkspaceKey | undefined => {
    const project = projectId === undefined ? undefined : stores.projects.findById(projectId);
    const workspace =
      project === undefined ? undefined : stores.workspaces.findById(project.workspaceId);
    if (workspace === undefined) {
      return undefined;
    }
    return workspace.kind === 'anonymous' ? ANONYMOUS_PROMPTS_KEY : workspace.id;
  };

/**
 * The texts a helper call of `projectId` runs with, read from the live config at every call so an edit applies to the next one: the
 * profile of the project's workspace (the anonymous session's under `anonymous`, never a session's id), `standard` when the call names
 * no project or the project is gone.
 */
export const promptSetOfProject =
  (view: () => PromptsView, stores: ProjectStores) => (projectId?: ProjectId) =>
    promptSetOf(view().prompts, promptKeyOfProject(stores)(projectId));

/** Whether the assistant sees the pictures of a call of `projectId` in `mode`: the switch of that project's profile. */
export const promptSeesOfProject =
  (view: () => PromptsView, stores: ProjectStores) =>
  (mode: PromptMode, projectId?: ProjectId): boolean =>
    promptSeesPictures(view().prompts, mode, promptKeyOfProject(stores)(projectId));

/**
 * The `prompts` section of `config.json` after a change, `undefined` when nothing is left (so the key goes). `current` is the section
 * the studio holds now, used as the base when the stored one does not parse as it stands (it holds a key a newer build wrote); the
 * result is validated by the config's own schema afterwards.
 * @throws {AppError} `INVALID_INPUT` as `applyPromptsPatch`.
 */
const promptsFile = (
  stored: unknown,
  patch: PromptsSettingsPatch,
  current?: PromptsSettings,
): PromptsSettings | undefined => {
  if (stored === undefined) {
    return applyPromptsPatch(undefined, patch);
  }
  const parsed = PromptsSettingsSchema.safeParse(stored);
  return applyPromptsPatch(parsed.success ? parsed.data : current, patch);
};

/** The `prompts` key a write puts in the file: the change applied; nothing when the write leaves prompts alone. */
export const promptsPart = (
  stored: unknown,
  patch: PromptsSettingsPatch | undefined,
  current?: PromptsSettings,
): { prompts?: PromptsSettings | undefined } =>
  patch === undefined ? {} : { prompts: promptsFile(stored, patch, current) };

/** The settings the delete of a workspace writes to: its `config` and its one write path. */
interface PromptSettings {
  config: () => PromptsView;
  set: (patch: { prompts: PromptsSettingsPatch }) => Promise<unknown>;
}

/**
 * Takes a deleted workspace's place in the mapping out of `config.json` (through the one write path); its profile stays, with the
 * texts in it. Nothing is written when the workspace used none.
 */
export const forgetPromptAssign = async (
  settings: PromptSettings,
  workspace: PromptWorkspaceKey,
): Promise<void> => {
  if (settings.config().prompts?.assign?.[workspace] !== undefined) {
    await settings.set({ prompts: { assign: { [workspace]: null } } });
  }
};
