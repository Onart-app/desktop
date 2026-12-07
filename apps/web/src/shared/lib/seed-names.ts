import {
  ANONYMOUS_PROJECT_SLUG,
  BUILTIN_NEGATIVES,
  DEFAULT_PROJECT_NAME,
  MAIN_WORKSPACE_ID,
} from '@onart/contracts';
import { uk } from '@onart/i18n';

import { w } from '../i18n/index.ts';

const seeds = () => w().web.shared.lib.seedNames;

/** The built-in negatives' ids in the order of `BUILTIN_NEGATIVES`, each with the key of its word. */
const NEGATIVE_KEYS = [
  'general',
  'people',
  'objects',
  'landscape',
  'graphics',
  'threeD',
  'noText',
] as const;

/** The words of the project the studio names when a workspace would hold none: the stored name is the seed's, with its number kept. */
const DEFAULT_PROJECT = new RegExp(String.raw`^${DEFAULT_PROJECT_NAME}(?: (\d+))?$`, 'u');

/**
 * The name of a workspace as the window says it: the workspace the studio seeds and the anonymous session's read the tree's word
 * while their stored name is still the seed's (a name he gave stays, in both languages). Stored names are never rewritten.
 */
export function workspaceName(workspace: {
  id?: string | undefined;
  name: string;
  kind?: string | undefined;
}): string {
  if (workspace.kind === 'anonymous') {
    return seeds().anonymousWorkspace;
  }
  // a caller that holds no id (a deletion's list of folders) matches the seeded name alone
  return (workspace.id === undefined || workspace.id === MAIN_WORKSPACE_ID) &&
    workspace.name === uk.web.shared.lib.seedNames.mainWorkspace
    ? seeds().mainWorkspace
    : workspace.name;
}

/** The name of a project as the window says it: the seed `DEFAULT_PROJECT_NAME` (with its number) and the anonymous session's project read the tree's word. */
export function projectName(project: { name: string; slug?: string | undefined }): string {
  if (project.slug === ANONYMOUS_PROJECT_SLUG) {
    return seeds().anonymousProject;
  }
  const number = DEFAULT_PROJECT.exec(project.name)?.[1];
  return number === undefined && project.name !== DEFAULT_PROJECT_NAME
    ? project.name
    : `${seeds().defaultProject}${number === undefined ? '' : ` ${number}`}`;
}

/** The name of a saved text as the window says it: one of the seven built-in negatives still under its seeded name reads the tree's word. */
export function presetName(preset: { id: string; name: string }): string {
  const at = BUILTIN_NEGATIVES.findIndex((one) => one.id === preset.id);
  const key = NEGATIVE_KEYS[at];
  return key !== undefined && BUILTIN_NEGATIVES[at]?.name === preset.name
    ? seeds().negatives[key]
    : preset.name;
}

/** The anonymous session's workspace as a menu row says it, before any session exists to name. */
export const anonymousWorkspaceName = (): string => seeds().anonymousWorkspace;
