import {
  AREA_PROMPTS,
  AREA_ROUTE_DEFAULTS,
  ID_RANDOM_LENGTH,
  PROMPT_PICTURE_KEYS,
  PROMPT_PROFILE_NAME_MAX,
  promptProfileIdOf,
  STANDARD_PROMPT_PROFILE,
} from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { inversePatch } from '../../shared/lib/index.ts';
import { PROMPT_PLACES } from '../../entities/settings/index.ts';

import type {
  AreaKind,
  AreaPromptKey,
  LlmSettings,
  PromptMode,
  PromptProfile,
  PromptProfileId,
  PromptProfilePatch,
  PromptsSettings,
  PromptTextKey,
  PromptTextView,
  PromptWorkspaceKey,
  SettingsSetInput,
} from '@onart/contracts';
import type { PromptPlace } from '../../entities/settings/index.ts';
import type { MenuEntry } from '../../shared/ui/index.ts';

const t = () => w().web.widgets.cSettingsPrompts;

/** One place of the section: the assistant's text it runs, and for an area kind its kind and the ready text the model gets when the assistant does not write the prompt. */
interface PlaceDef {
  readonly mode: PromptMode;
  readonly kind?: AreaKind;
  readonly ready?: AreaPromptKey;
  /** The key of the switch that shows the assistant the request's pictures (only «Новий промт» and «Правка» have one). */
  readonly pictures?: (typeof PROMPT_PICTURE_KEYS)[number];
}

/** The places and what each one runs: the assistant's three modes, then the three area kinds. */
const PLACES: Readonly<Record<PromptPlace, PlaceDef>> = {
  create: { mode: 'create', pictures: 'createPictures' },
  edit: { mode: 'edit', pictures: 'editPictures' },
  describe: { mode: 'describe' },
  remove: { mode: 'remove', kind: 'remove', ready: AREA_PROMPTS.remove },
  fix: { mode: 'area', kind: 'edit', ready: AREA_PROMPTS.edit },
  detail: { mode: 'detail', kind: 'detail', ready: AREA_PROMPTS.detail },
};

/** The name of a place: the assistant mode's, or the area kind's. */
export const placeLabel = (place: PromptPlace): string => {
  const { kind } = PLACES[place];
  return kind === undefined
    ? t().modes[place as 'create' | 'edit' | 'describe']
    : w().common.areaKinds[kind];
};

/**
 * The six places in order, as the row of modes lists them: a thin divider before the first area kind, and before each area kind the colour
 * of its brush (the custom properties `+mask-stripes` states).
 */
export const placeOptions = (): readonly {
  value: PromptPlace;
  label: string;
  dot?: string;
  divider?: boolean;
}[] =>
  PROMPT_PLACES.map((place, index) => {
    const { kind } = PLACES[place];
    const first =
      kind !== undefined && PLACES[PROMPT_PLACES[index - 1] ?? place].kind === undefined;
    return {
      value: place,
      label: placeLabel(place),
      ...(kind === undefined ? {} : { dot: `var(--mask-${kind}-light)` }),
      ...(first ? { divider: true } : {}),
    };
  });

/** The six places as the phone's select lists them: the assistant's modes and the area kinds apart by a divider (the select draws no dots). */
export const placeEntries = (): readonly MenuEntry[] =>
  placeOptions().flatMap(({ value, label, divider }) =>
    divider === true ? ['sep' as const, { value, label }] : [{ value, label }],
  );

/** Whether the assistant writes the prompt at `place`: always in its three modes, in an area kind while its switch is on. */
const assistantRuns = (place: PromptPlace, route: boolean | undefined): boolean =>
  PLACES[place].kind === undefined || route === true;

/** The area kind of `place` (none for the assistant's three modes). */
export const kindOfPlace = (place: PromptPlace): AreaKind | undefined => PLACES[place].kind;

/** Whether the assistant writes the area kind's prompt now: the switch of the profile in force, else its default; none outside the area kinds. */
export const routeOn = (
  place: PromptPlace,
  routes: Readonly<Record<AreaKind, boolean>> | undefined,
): boolean | undefined => {
  const { kind } = PLACES[place];
  return kind === undefined ? undefined : (routes?.[kind] ?? AREA_ROUTE_DEFAULTS[kind]);
};

/** The key of the text the field shows at `place`: the assistant's instruction, or (an area kind with its switch off) the ready text for the model. */
export const textKeyOf = (place: PromptPlace, route: boolean | undefined): PromptTextKey => {
  const { mode, ready } = PLACES[place];
  return route === false && ready !== undefined ? ready : mode;
};

/** The key of the pictures switch at `place`; none in «Опис кадру» and the area kinds. */
export const picturesKeyOf = (place: PromptPlace): PlaceDef['pictures'] => PLACES[place].pictures;

/** The one sentence under the modes: what this place does with the text, and that there is no assistant to do it when none is set. */
export const sentenceOf = (
  place: PromptPlace,
  route: boolean | undefined,
  assistantSet: boolean,
): string => {
  const { says } = t();
  const base =
    PLACES[place].kind === undefined
      ? says[place as 'create' | 'edit' | 'describe']
      : says[route === true ? 'areaAssistant' : 'areaReady'];
  return assistantRuns(place, route) && !assistantSet ? `${base} ${t().noAssistant}` : base;
};

/** Whether the assistant is set up to answer: a model picked in the studio, or a model named on the other server. */
export const assistantIsSet = (llm: LlmSettings | undefined): boolean => {
  if (llm === undefined) {
    return false;
  }
  return llm.source === 'studio' ? llm.local?.active !== undefined : (llm.model ?? '') !== '';
};

/** The name a profile is shown by: the built-in one by the studio's word, his own by the name he gave. */
export const profileName = (id: PromptProfileId, profiles: PromptsSettings['profiles']): string =>
  id === STANDARD_PROMPT_PROFILE ? t().standardName : (profiles?.[id]?.name ?? id);

/** The ids of the profiles in the order the select lists them: «Стандартний», then his own as the file holds them. */
export const profileIds = (profiles: PromptsSettings['profiles']): PromptProfileId[] => [
  STANDARD_PROMPT_PROFILE,
  ...(Object.keys(profiles ?? {}) as PromptProfileId[]).filter(
    (id) => id !== STANDARD_PROMPT_PROFILE,
  ),
];

/** The acts of the profile menu, by the value their rows report. */
export const PROFILE_ACTS = {
  new: 'profile:new',
  rename: 'profile:rename',
  copy: 'profile:copy',
  delete: 'profile:delete',
} as const;
/** One act of the profile menu. */
export type ProfileAct = (typeof PROFILE_ACTS)[keyof typeof PROFILE_ACTS];

/** The act a row's value names, or null for a profile's own row. */
export const profileActOf = (value: string): ProfileAct | null =>
  (Object.values(PROFILE_ACTS) as string[]).includes(value) ? (value as ProfileAct) : null;

/**
 * The profile select's menu: every profile, then (on the PC) the four acts; «Перейменувати» and «Видалити» stand dimmed on «Стандартний»,
 * which is never renamed or deleted.
 */
export function profileEntries(
  profiles: PromptsSettings['profiles'],
  current: PromptProfileId,
  canAct: boolean,
): MenuEntry[] {
  const rows: MenuEntry[] = profileIds(profiles).map((id) => ({
    value: id,
    label: profileName(id, profiles),
  }));
  if (!canAct) {
    return rows;
  }
  const locked = current === STANDARD_PROMPT_PROFILE;
  const act = (value: ProfileAct, label: string, fixed: boolean): MenuEntry => ({
    value,
    label,
    action: true,
    ...(fixed ? { disabled: true, hint: t().standardLocked } : {}),
  });
  const { acts } = t();
  return [
    ...rows,
    'sep',
    act(PROFILE_ACTS.new, acts.new, false),
    act(PROFILE_ACTS.rename, acts.rename, locked),
    act(PROFILE_ACTS.copy, acts.copy, false),
    act(PROFILE_ACTS.delete, acts.delete, locked),
  ];
}

/** Who may use a profile: a workspace (its id and name) or the anonymous session. */
export interface PromptUser {
  readonly key: PromptWorkspaceKey;
  readonly name: string;
}

/** The profile `key` uses: its own, else «Стандартний». */
const profileOf = (assign: PromptsSettings['assign'], key: PromptWorkspaceKey): PromptProfileId =>
  assign?.[key] ?? STANDARD_PROMPT_PROFILE;

/** The users that stand on `profile`, in the order of `users`. */
export const usersOf = (
  users: readonly PromptUser[],
  assign: PromptsSettings['assign'],
  profile: PromptProfileId,
): PromptUser[] => users.filter((user) => profileOf(assign, user.key) === profile);

/** The line at the profile's title: the first three users by name, the rest counted. */
export function usersLine(names: readonly string[]): string {
  if (names.length === 0) {
    return t().nobody;
  }
  const head = names.slice(0, 3).join(', ');
  return names.length > 3 ? t().usedByMore(head, names.length - 3) : t().usedBy(head);
}

/** The «Простори» menu: every workspace and the anonymous session; one that stands on another profile says which. */
export const workspaceEntries = (
  users: readonly PromptUser[],
  assign: PromptsSettings['assign'],
  profiles: PromptsSettings['profiles'],
  profile: PromptProfileId,
): MenuEntry[] =>
  users.map((user) => {
    const now = profileOf(assign, user.key);
    return {
      value: user.key,
      label: user.name,
      ...(now === profile ? {} : { meta: t().nowOn(profileName(now, profiles)) }),
    };
  });

/** What a commit of the text area does. */
export type DraftAction = { kind: 'none' } | { kind: 'set'; text: string } | { kind: 'reset' };

/** The text as the studio stores it: Windows line ends become `\n`, the ends are trimmed. */
const tidyText = (text: string): string => text.replaceAll('\r\n', '\n').trim();

/**
 * What committing `draft` does, given the text in force: nothing when it says the same; a reset when it is blank (a blank text is no
 * text: the shipped one runs); else the new text.
 */
export function draftAction(draft: string, stored: PromptTextView): DraftAction {
  const text = tidyText(draft);
  if (text === tidyText(stored.text)) {
    return { kind: 'none' };
  }
  return text === '' ? { kind: 'reset' } : { kind: 'set', text };
}

/** «Скинути до типового» shows only while the text in force is a departure of the profile. */
export const canReset = (stored: PromptTextView | undefined): boolean =>
  stored?.source === 'departure';

/** A name for a copy of `name`: «<name> 2», or the next number free among `taken`, within the name's length. */
export function copyName(name: string, taken: readonly string[]): string {
  for (let n = 2; ; n += 1) {
    const suffix = ` ${String(n)}`;
    const next = `${name.slice(0, PROMPT_PROFILE_NAME_MAX - suffix.length)}${suffix}`;
    if (!taken.includes(next)) {
      return next;
    }
  }
}

/** A new id of a profile: the prefix and ten characters of the id alphabet (its length divides 256, so none is likelier). */
export function newProfileId(): PromptProfileId {
  return promptProfileIdOf(crypto.getRandomValues(new Uint8Array(ID_RANDOM_LENGTH)));
}

/** A change of one profile as a `settings.set` input. */
const profilePatch = (
  id: PromptProfileId,
  change: PromptProfilePatch | null,
): SettingsSetInput => ({
  prompts: { profiles: { [id]: change } },
});

/** The profile's text `key` set to `text` (an empty one brings the shipped text back). */
export const textPatch = (
  id: PromptProfileId,
  key: PromptTextKey,
  text: string,
): SettingsSetInput => profilePatch(id, { [key]: text });

/** An area kind's switch set. */
export const routePatch = (id: PromptProfileId, kind: AreaKind, on: boolean): SettingsSetInput =>
  profilePatch(id, { routes: { [kind]: on } });

/** A pictures switch set. */
export const picturesPatch = (
  id: PromptProfileId,
  key: NonNullable<PlaceDef['pictures']>,
  on: boolean,
): SettingsSetInput => profilePatch(id, { [key]: on });

/** A profile renamed. */
export const renamePatch = (id: PromptProfileId, name: string): SettingsSetInput =>
  profilePatch(id, { name });

/** A new profile `id` named `name` holding the departures of `source`: a copy that then moves on its own. */
export const createPatch = (
  id: PromptProfileId,
  name: string,
  source: PromptProfile | undefined,
): SettingsSetInput => {
  return profilePatch(id, { ...source, name });
};

/** Workspaces `keys` moved to `profile`; on «Стандартний» the entry leaves the mapping. */
export const assignPatch = (
  keys: readonly PromptWorkspaceKey[],
  profile: PromptProfileId,
): SettingsSetInput => ({
  prompts: {
    assign: Object.fromEntries(
      keys.map((key) => [key, profile === STANDARD_PROMPT_PROFILE ? null : profile]),
    ),
  },
});

/** A profile deleted, the workspaces that used it back on «Стандартний», in the same write. */
export const deletePatch = (
  id: PromptProfileId,
  users: readonly PromptWorkspaceKey[],
): SettingsSetInput => ({
  prompts: {
    profiles: { [id]: null },
    assign: Object.fromEntries(users.map((key) => [key, null])),
  },
});

/**
 * What a leaf of a prompts patch holds when the settings have none: a profile or a mapping entry that is not there is `null` (it is removed), a
 * route its default, a pictures switch on, a text none.
 */
export const absentOf = (path: readonly string[]): string | boolean | null => {
  const leaf = path.at(-1) ?? '';
  if ((path[1] === 'profiles' && path.length === 3) || path[1] === 'assign') {
    return null;
  }
  if (path.includes('routes')) {
    return AREA_ROUTE_DEFAULTS[leaf as AreaKind];
  }
  return (PROMPT_PICTURE_KEYS as readonly string[]).includes(leaf) ? true : '';
};

/**
 * The patch that rolls `patch` back over the settings `current`: the old value of each leaf, and a profile the patch makes (one the settings do
 * not hold yet) removed whole.
 */
export function promptsInverse(current: unknown, patch: SettingsSetInput): SettingsSetInput {
  const known = (current as { prompts?: PromptsSettings } | undefined)?.prompts?.profiles ?? {};
  const profiles = patch.prompts?.profiles ?? {};
  const made = Object.entries(profiles)
    .filter(([id, change]) => change !== null && known[id as PromptProfileId] === undefined)
    .map(([id]) => id);
  const rest = {
    ...patch,
    prompts: {
      ...patch.prompts,
      profiles: Object.fromEntries(Object.entries(profiles).filter(([id]) => !made.includes(id))),
    },
  };
  const back = inversePatch(current, rest, absentOf) as {
    prompts: NonNullable<SettingsSetInput['prompts']>;
  };
  return {
    ...patch,
    prompts: {
      ...back.prompts,
      profiles: { ...back.prompts.profiles, ...Object.fromEntries(made.map((id) => [id, null])) },
    },
  };
}
