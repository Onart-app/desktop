/**
 * The «Промти» section's profiles as the file holds them: one change applied under the one write path. Pure: the settings store
 * calls it. Only departures are kept: a text blank or equal to the shipped one, a picture switch that is on, a route equal to its
 * default leave the file.
 */
import {
  AppError,
  AREA_ROUTE_DEFAULTS,
  PROMPT_PICTURE_KEYS,
  PROMPT_TEXT_KEYS,
  STANDARD_PROMPT_PROFILE,
} from '@onart/contracts';

import { isStandardText, tidy } from './released-texts.ts';

import type {
  AreaKind,
  PromptProfile,
  PromptProfileId,
  PromptProfilePatch,
  PromptsSettings,
  PromptsSettingsPatch,
  PromptTextKey,
  PromptWorkspaceKey,
} from '@onart/contracts';

const refuse = (message: string, reason: string): AppError =>
  new AppError('INVALID_INPUT', message, { details: { reason } });

/**
 * The texts of a profile after a change: the stored ones the patch does not name stay; a named one takes its tidied form. A text leaves
 * when blank or standard (the shipped one of this build or of any release), a stored one too, so an update drops the standard texts
 * an earlier build stored while a text the user wrote stays as it is.
 */
const textsAfter = (
  base: PromptProfile,
  patch: PromptProfilePatch,
): Partial<Record<PromptTextKey, string>> =>
  Object.fromEntries(
    PROMPT_TEXT_KEYS.flatMap((key) => {
      const named = patch[key];
      const text = named === undefined ? base[key] : tidy(named);
      return text !== undefined && text !== '' && !isStandardText(key, text) ? [[key, text]] : [];
    }),
  );

/** The picture switches after a change: only a `false` is kept. */
const picturesAfter = (base: PromptProfile, patch: PromptProfilePatch) =>
  Object.fromEntries(
    PROMPT_PICTURE_KEYS.flatMap((key) =>
      (patch[key] ?? base[key]) === false ? [[key, false]] : [],
    ),
  );

/** The routes after a change: the named kinds take their value, and one equal to its default leaves. */
const routesAfter = (base: PromptProfile, patch: PromptProfilePatch) => {
  const merged: Partial<Record<AreaKind, boolean>> = { ...base.routes, ...patch.routes };
  const kept = Object.entries(merged).filter(
    ([kind, on]) => on !== AREA_ROUTE_DEFAULTS[kind as AreaKind],
  );
  return kept.length === 0 ? {} : { routes: Object.fromEntries(kept) };
};

/** One profile after its patch; `base` is what it held (or the copy it is made from). */
const profileAfter = (
  id: PromptProfileId,
  base: PromptProfile,
  patch: PromptProfilePatch,
): PromptProfile => {
  const standard = id === STANDARD_PROMPT_PROFILE;
  if (standard && patch.name !== undefined) {
    throw refuse('The standard profile has no name to change', 'standard-name');
  }
  const name = patch.name ?? base.name;
  if (!standard && name === undefined) {
    throw refuse('A profile needs a name', 'profile-name');
  }
  return {
    ...(standard || name === undefined ? {} : { name }),
    ...textsAfter(base, patch),
    ...picturesAfter(base, patch),
    ...routesAfter(base, patch),
  };
};

/** The section while a change is applied: the profiles and the mapping. */
interface Section {
  readonly profiles: Map<PromptProfileId, PromptProfile>;
  readonly assign: Map<PromptWorkspaceKey, PromptProfileId>;
}

/** Deletes a profile (its workspaces go back to `standard`), or changes or makes one. */
const changeProfile = (
  { profiles, assign }: Section,
  key: PromptProfileId,
  change: PromptProfilePatch | null,
): void => {
  if (change === null) {
    if (key === STANDARD_PROMPT_PROFILE) {
      throw refuse('The standard profile is never deleted', 'standard-delete');
    }
    profiles.delete(key);
    for (const [workspace, used] of assign) {
      if (used === key) {
        assign.delete(workspace);
      }
    }
    return;
  }
  const held = profiles.get(key);
  const copyOf = held === undefined ? change.copyOf : undefined;
  const copied = copyOf === undefined ? undefined : profiles.get(copyOf);
  if (copyOf !== undefined && copied === undefined && copyOf !== STANDARD_PROMPT_PROFILE) {
    throw refuse(`There is no profile ${copyOf} to copy`, 'profile-missing');
  }
  profiles.set(key, profileAfter(key, held ?? copied ?? {}, change));
};

/** Puts a workspace on a profile; `null` and `standard` put it back on the default, a profile the file does not hold is refused. */
const assignProfile = (
  { profiles, assign }: Section,
  workspace: PromptWorkspaceKey,
  to: PromptProfileId | null,
): void => {
  if (to === null || to === STANDARD_PROMPT_PROFILE) {
    assign.delete(workspace);
    return;
  }
  if (!profiles.has(to)) {
    throw refuse(`There is no profile ${to} to use`, 'profile-missing');
  }
  assign.set(workspace, to);
};

/** The section as a file holds it: empty parts left out; `undefined` when nothing is left. */
const sectionFile = ({ profiles, assign }: Section): PromptsSettings | undefined => {
  const file: PromptsSettings = {
    ...(profiles.size === 0 ? {} : { profiles: Object.fromEntries(profiles) }),
    ...(assign.size === 0 ? {} : { assign: Object.fromEntries(assign) }),
  };
  return Object.keys(file).length === 0 ? undefined : file;
};

/** The section as the file holds it: an empty `standard` and empty parts left out; `undefined` when nothing is left. */
const fileOf = (section: Section): PromptsSettings | undefined => {
  if (Object.keys(section.profiles.get(STANDARD_PROMPT_PROFILE) ?? {}).length === 0) {
    section.profiles.delete(STANDARD_PROMPT_PROFILE);
  }
  return sectionFile(section);
};

/**
 * The section after a change. Profiles first: `null` deletes one (the workspaces that used it go back to `standard`; `standard` itself is
 * refused), an object changes it, or makes it when the file holds none (a copy of `copyOf` first, then the patch on top). Then the
 * mapping: `null` puts a workspace back on `standard`; a profile the file does not hold is refused. `undefined` when nothing is left.
 * @throws {AppError} `INVALID_INPUT` (`reason`: `standard-delete`, `standard-name`, `profile-name`, `profile-missing`).
 */
export const applyPromptsPatch = (
  current: PromptsSettings | undefined,
  patch: PromptsSettingsPatch,
): PromptsSettings | undefined => {
  const section: Section = {
    profiles: new Map(
      Object.entries(current?.profiles ?? {}) as [PromptProfileId, PromptProfile][],
    ),
    assign: new Map(
      Object.entries(current?.assign ?? {}) as [PromptWorkspaceKey, PromptProfileId][],
    ),
  };
  for (const [key, change] of Object.entries(patch.profiles ?? {}) as [
    PromptProfileId,
    PromptProfilePatch | null | undefined,
  ][]) {
    if (change !== undefined) {
      changeProfile(section, key, change);
    }
  }
  for (const [workspace, to] of Object.entries(patch.assign ?? {}) as [
    PromptWorkspaceKey,
    PromptProfileId | null | undefined,
  ][]) {
    if (to !== undefined) {
      assignProfile(section, workspace, to);
    }
  }
  return fileOf(section);
};
