import {
  AppError,
  AREA_KINDS,
  AREA_PROMPTS,
  AREA_ROUTE_DEFAULTS,
  PROMPT_MODES,
  PROMPT_PICTURE_SWITCHES,
  PROMPT_TEXT_KEYS,
  STANDARD_PROMPT_PROFILE,
} from '@onart/contracts';

import { areaTextOf } from './area-prompts.ts';
import { isStandardText } from './released-texts.ts';
import { promptTextOf } from './system-prompt.ts';

import type { PromptTextOverrides } from './system-prompt.ts';
import type {
  AreaKind,
  PromptMode,
  PromptProfile,
  PromptProfileId,
  PromptsSettings,
  PromptTextKey,
  PromptTexts,
  PromptTextsInput,
  PromptTextView,
  PromptWorkspaceKey,
} from '@onart/contracts';

/** Whether the profile exists: `standard` always does, the others when the file holds them. */
const exists = (prompts: PromptsSettings | undefined, profile: PromptProfileId): boolean =>
  profile === STANDARD_PROMPT_PROFILE || prompts?.profiles?.[profile] !== undefined;

/**
 * The profile a workspace (or the anonymous session) uses: the one the mapping names, `standard` when it names none or names one the
 * file no longer holds. A call that names no workspace uses `standard`.
 */
export const promptProfileOf = (
  prompts: PromptsSettings | undefined,
  workspace?: PromptWorkspaceKey,
): PromptProfileId => {
  const named = workspace === undefined ? undefined : prompts?.assign?.[workspace];
  return named !== undefined && exists(prompts, named) ? named : STANDARD_PROMPT_PROFILE;
};

const profileOf = (prompts: PromptsSettings | undefined, id: PromptProfileId): PromptProfile =>
  prompts?.profiles?.[id] ?? {};

/**
 * Whether a profile holds a text of its own for the key: a blank one is none, and neither is one left standard (the shipped text of
 * this build or of any release, which an earlier build stored), so the running build's shipped text runs in its place.
 */
const departs = (profile: PromptProfile, key: PromptTextKey): boolean => {
  const text = profile[key]?.trim() ?? '';
  return text !== '' && !isStandardText(key, text);
};

/** The texts a profile holds, only the keys it has a text for. */
const textsOf = (profile: PromptProfile): PromptTextOverrides =>
  Object.fromEntries(
    PROMPT_TEXT_KEYS.filter((key) => departs(profile, key)).map((key) => [key, profile[key]]),
  );

/**
 * The texts a helper call runs with: the departures of the profile its workspace uses (`standard` for a call that names no workspace).
 * Every other text is the shipped one, so a later change of a shipped text reaches every text left at it.
 */
export const promptSetOf = (
  prompts: PromptsSettings | undefined,
  workspace?: PromptWorkspaceKey,
): PromptTextOverrides => textsOf(profileOf(prompts, promptProfileOf(prompts, workspace)));

/** A profile's area kinds' routes with the defaults filled in. */
const routesIn = ({ routes }: PromptProfile): Record<AreaKind, boolean> => ({
  remove: routes?.remove ?? AREA_ROUTE_DEFAULTS.remove,
  edit: routes?.edit ?? AREA_ROUTE_DEFAULTS.edit,
  detail: routes?.detail ?? AREA_ROUTE_DEFAULTS.detail,
});

/** The area kinds' routes of the profile a workspace uses, defaults filled in (`areaRouteOf` takes them). */
export const promptRoutesOf = (
  prompts: PromptsSettings | undefined,
  workspace?: PromptWorkspaceKey,
): Record<AreaKind, boolean> => routesIn(profileOf(prompts, promptProfileOf(prompts, workspace)));

/**
 * The texts a profile runs with, its picture switches and routes in force, and who uses it (`settings.prompts`). The profile is
 * `input.profile`, else the one `input.workspace` uses, else `standard`; `usedBy` lists the keys the mapping names for it (everything else
 * uses `standard`). A text is `shipped` or a `departure` of the profile; the editor shows the one English middle.
 * @throws {AppError} `NOT_FOUND` when `input.profile` names a profile the file does not hold.
 */
export const promptTextsInForce = (
  prompts: PromptsSettings | undefined,
  input: PromptTextsInput = {},
): PromptTexts => {
  if (input.profile !== undefined && !exists(prompts, input.profile)) {
    throw new AppError('NOT_FOUND', `There is no prompt profile ${input.profile}`);
  }
  const id = input.profile ?? promptProfileOf(prompts, input.workspace);
  const profile = profileOf(prompts, id);
  const set = textsOf(profile);
  const source = (key: PromptTextKey): PromptTextView['source'] =>
    departs(profile, key) ? 'departure' : 'shipped';
  const modes = Object.fromEntries(
    PROMPT_MODES.map((mode) => [mode, { text: promptTextOf(mode, set), source: source(mode) }]),
  ) as Record<PromptMode, PromptTextView>;
  const areas = Object.fromEntries(
    AREA_KINDS.map((kind) => [
      AREA_PROMPTS[kind],
      { text: areaTextOf(kind, set), source: source(AREA_PROMPTS[kind]) },
    ]),
  ) as Record<(typeof AREA_PROMPTS)[AreaKind], PromptTextView>;
  return {
    profile: id,
    texts: { ...modes, ...areas },
    pictures: {
      createPictures: profile.createPictures !== false,
      editPictures: profile.editPictures !== false,
    },
    routes: routesIn(profile),
    usedBy: Object.entries(prompts?.assign ?? {})
      .filter(([, used]) => used === id)
      .map(([key]) => key as PromptWorkspaceKey),
  };
};

/**
 * Whether the assistant sees the pictures of a request when it writes in `mode` for `workspace` (its profile's switch): on unless the
 * profile holds `false`. «Опис зображення», «Деталізація» and the area kinds have no switch: they always see their picture.
 */
export const promptSeesPictures = (
  prompts: PromptsSettings | undefined,
  mode: PromptMode,
  workspace?: PromptWorkspaceKey,
): boolean => {
  const key = mode === 'create' || mode === 'edit' ? PROMPT_PICTURE_SWITCHES[mode] : undefined;
  return (
    key === undefined || profileOf(prompts, promptProfileOf(prompts, workspace))[key] !== false
  );
};
