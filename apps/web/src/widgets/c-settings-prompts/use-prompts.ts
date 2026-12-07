import { ANONYMOUS_PROMPTS_KEY, STANDARD_PROMPT_PROFILE } from '@onart/contracts';
import { useQuery } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';

import {
  useSettings,
  useSettingsReadOnly,
  useSettingSwitch,
  usePromptsPick,
} from '../../entities/settings/index.ts';
import { normalWorkspaces, useWorkspaces } from '../../entities/workspace/index.ts';
import { useSettingActs, useStudioApi } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { anonymousWorkspaceName, focusLeft, workspaceName } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import {
  absentOf,
  assignPatch,
  assistantIsSet,
  canReset,
  copyName,
  createPatch,
  deletePatch,
  draftAction,
  kindOfPlace,
  newProfileId,
  PROFILE_ACTS,
  picturesKeyOf,
  picturesPatch,
  placeLabel,
  profileActOf,
  profileEntries,
  profileIds,
  profileName,
  promptsInverse,
  renamePatch,
  routeOn,
  routePatch,
  sentenceOf,
  textKeyOf,
  textPatch,
  usersLine,
  usersOf,
  workspaceEntries,
} from './prompts-view.ts';

import type {
  PromptProfileId,
  PromptTextKey,
  PromptTextView,
  PromptWorkspaceKey,
} from '@onart/contracts';
import type { PromptUser } from './prompts-view.ts';

const t = () => w().web.widgets.cSettingsPrompts;

/** How every `settings.set` of the section reads and rolls back its patch. */
const ROLLBACK = { absent: absentOf, inverse: promptsInverse } as const;

/**
 * What the section shows: the place and profile picked (`usePromptsPick`, kept for the window's life), the text in force for them
 * (`settings.prompts`, refreshed by `settings.changed`: never a copy) and the field's draft, which follows it unless the user has an
 * unsent edit. Another device reads the same and changes nothing.
 */
function usePromptsView() {
  const { orpc } = useStudioApi();
  const pick = usePromptsPick();
  const settings = useSettings();
  const workspaces = useWorkspaces();
  const guest = useSettingsReadOnly();

  const profiles = computed(() => settings.data.value?.prompts?.profiles);
  const assign = computed(() => settings.data.value?.prompts?.assign);
  const users = computed<PromptUser[]>(() => [
    ...normalWorkspaces(workspaces.data.value).map((one) => ({
      key: one.id,
      name: workspaceName(one),
    })),
    { key: ANONYMOUS_PROMPTS_KEY, name: anonymousWorkspaceName() },
  ]);

  // a profile that was deleted (here or elsewhere) while it was open falls back to «Стандартний»
  watch(
    [() => pick.profile, profiles, () => settings.isSuccess.value] as const,
    ([profile, held, loaded]) => {
      if (loaded && !profileIds(held).includes(profile)) {
        pick.profile = STANDARD_PROMPT_PROFILE;
      }
    },
    { immediate: true },
  );

  const texts = useQuery(
    orpc.settings.prompts.queryOptions({
      input: computed(() => ({ profile: pick.profile })),
      placeholderData: (previous) => previous,
    }),
  );
  const route = computed(() => routeOn(pick.place, texts.data.value?.routes));
  const key = computed(() => textKeyOf(pick.place, route.value));
  const current = computed(() => texts.data.value?.texts[key.value]);
  const draft = ref('');

  watch(
    [key, () => pick.profile, () => current.value?.text] as const,
    ([now, profile, text], [was, wasProfile, wasText]) => {
      // a text typed since the last stored one is the user's unsent edit: the echo of the commit before it must not take it away
      const moved = now !== was || profile !== wasProfile;
      if (moved || wasText === undefined || draft.value === wasText || draft.value === text) {
        draft.value = text ?? '';
      }
    },
    { immediate: true },
  );

  return {
    texts,
    settings,
    pick,
    profiles,
    assign,
    users,
    route,
    key,
    current,
    draft,
    /** The texts may be changed from this device: this PC, or another device whose right «Налаштування» is on. */
    onPc: computed(() => !guest.value),
    onThis: computed(() => usersOf(users.value, assign.value, pick.profile)),
  };
}

/** The commits of the text field and the switches: each is ONE `settings.set`, a row of the history or a toast with «Скасувати». */
function useTextActs(view: ReturnType<typeof usePromptsView>) {
  const { pick, current, draft, onPc } = view;
  const acts = useSettingActs();

  /** Takes the text in force into the draft once the studio has answered, for the profile and text still on screen. */
  async function follow(profile: PromptProfileId, key: PromptTextKey): Promise<void> {
    const fresh = await view.texts.refetch();
    if (pick.profile === profile && view.key.value === key && fresh.data !== undefined) {
      draft.value = fresh.data.texts[key].text;
    }
  }

  /** Brings the shipped text of `key` back; the toast keeps the way back. */
  async function reset(profile: PromptProfileId, key: PromptTextKey): Promise<void> {
    const { flips } = await acts.send(textPatch(profile, key, ''), ROLLBACK);
    if (flips !== null) {
      showToast({ text: t().resetDone, mark: 'prompt' as const, ...flips });
    }
  }

  /** A commit of the text field: focus left it. */
  async function commit(): Promise<void> {
    const { profile } = pick;
    const { value: key } = view.key;
    const now: PromptTextView | undefined = current.value;
    if (now === undefined || !onPc.value) {
      return;
    }
    const action = draftAction(draft.value, now);
    try {
      if (action.kind === 'reset') {
        await reset(profile, key);
      } else if (action.kind === 'set') {
        await acts.act(
          textPatch(profile, key, action.text),
          t().textChanged(placeLabel(pick.place)),
          ROLLBACK,
        );
      }
    } catch {
      showToast({ text: t().notSaved, failed: true });
    }
    await follow(profile, key);
  }

  /** «Скинути до типового». */
  async function resetNow(): Promise<void> {
    const { profile } = pick;
    const { value: key } = view.key;
    try {
      await reset(profile, key);
    } catch {
      showToast({ text: t().notSaved, failed: true });
    }
    await follow(profile, key);
  }

  return { commit, resetNow };
}

/** The two switches of a place: the assistant sees the pictures (the assistant's modes), the assistant writes the prompt (an area kind); each is ONE `settings.set` of the profile in view. */
function useSwitchActs(view: ReturnType<typeof usePromptsView>) {
  const { pick, route } = view;
  const acts = useSettingActs();
  const kind = computed(() => kindOfPlace(pick.place));
  const pictureKey = computed(() => picturesKeyOf(pick.place));
  const pictures = useSettingSwitch(
    computed(() => {
      const name = pictureKey.value;
      return name === undefined ? true : (view.texts.data.value?.pictures[name] ?? true);
    }),
    async (next) => {
      const name = pictureKey.value;
      if (name !== undefined) {
        await acts.act(
          picturesPatch(pick.profile, name, next),
          t().picturesSwitched(next),
          ROLLBACK,
        );
      }
    },
  );
  const assistant = useSettingSwitch(
    computed(() => route.value ?? false),
    async (next) => {
      if (kind.value !== undefined) {
        await acts.act(
          routePatch(pick.profile, kind.value, next),
          t().routeSwitched(placeLabel(pick.place), next),
          ROLLBACK,
        );
      }
    },
  );

  return {
    kind,
    pictureKey,
    picturesOn: pictures.on,
    pickPictures: pictures.pickSwitch,
    routeOn: assistant.on,
    pickRoute: assistant.pickSwitch,
  };
}

/** What a call of the section answers, or null after «Не збережено» said that it was refused. */
async function unlessRefused<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch {
    showToast({ text: t().notSaved, failed: true });
    return null;
  }
}

/** The acts that make a profile: a new one, a copy and a rename, each ONE `settings.set` with its way back. */
function useProfileMake(view: ReturnType<typeof usePromptsView>) {
  const { pick, profiles, settings } = view;
  const acts = useSettingActs();

  const name = computed(() => profileName(pick.profile, profiles.value));
  const rename = reactive({ open: false, draft: '', busy: false });

  /** Makes a copy of the profile in view, named «<name> 2», and shows it; the copy keeps the texts, switches and routes as they stand. */
  async function copy(): Promise<string | null> {
    const id = newProfileId();
    const taken = profileIds(profiles.value).map((one) => profileName(one, profiles.value));
    const given = copyName(name.value, taken);
    const done = await unlessRefused(() =>
      acts.act(
        createPatch(id, given, profiles.value?.[pick.profile]),
        t().profileMade(given),
        ROLLBACK,
      ),
    );
    if (done === null) {
      return null;
    }
    // the list has the new profile before the pick moves to it, so the pick is never taken for a deleted one
    await settings.refetch();
    pick.profile = id;
    return given;
  }

  /** «Новий профіль»: a copy of the one in view, and its name asked at once. */
  async function create(): Promise<void> {
    const given = await copy();
    if (given !== null) {
      openRename(given);
    }
  }

  function openRename(from = name.value): void {
    rename.draft = from;
    rename.open = true;
  }

  async function submitRename(): Promise<void> {
    const next = rename.draft.trim();
    if (next === '' || rename.busy || pick.profile === STANDARD_PROMPT_PROFILE) {
      return;
    }
    if (next === name.value) {
      rename.open = false;
      return;
    }
    rename.busy = true;
    const done = await unlessRefused(() =>
      acts.act(renamePatch(pick.profile, next), t().profileRenamed(next), ROLLBACK),
    );
    rename.busy = false;
    if (done !== null) {
      rename.open = false;
    }
  }

  return { name, rename, copy, create, openRename, submitRename };
}

/** The acts that take a profile away or move who uses it: a delete and the ticks of «Простори», each ONE `settings.set` with its way back. */
function useProfileMove(
  view: ReturnType<typeof usePromptsView>,
  make: ReturnType<typeof useProfileMake>,
) {
  const { pick, profiles, assign, users } = view;
  const acts = useSettingActs();
  const removing = ref(false);

  /** The delete the user confirmed: the workspaces of the profile go to «Стандартний» in the same write; the toast undoes both. */
  async function remove(): Promise<void> {
    const id = pick.profile;
    if (id === STANDARD_PROMPT_PROFILE) {
      return;
    }
    const gone = make.name.value;
    const keys = usersOf(users.value, assign.value, id).map((user) => user.key);
    pick.profile = STANDARD_PROMPT_PROFILE;
    const done = await unlessRefused(() => acts.send(deletePatch(id, keys), ROLLBACK));
    if (done === null) {
      pick.profile = id;
    } else if (done.flips !== null) {
      showToast({ text: t().profileDeleted(gone), mark: 'prompt' as const, ...done.flips });
    }
  }

  /** A press on an act row of the profile menu. */
  function onAct(value: string): void {
    const act = profileActOf(value);
    if (act === PROFILE_ACTS.new) {
      void make.create();
    } else if (act === PROFILE_ACTS.copy) {
      void make.copy();
    } else if (act === PROFILE_ACTS.rename) {
      make.openRename();
    } else if (act === PROFILE_ACTS.delete) {
      removing.value = true;
    }
  }

  /** A toggle in the «Простори» checklist: a ticked workspace moves to the profile in view, an unticked one goes back to «Стандартний» (it has no other way out of it). */
  async function setUsers(values: readonly string[]): Promise<void> {
    const here = view.onThis.value.map((user) => user.key as string);
    const added = values.filter((key) => !here.includes(key)) as PromptWorkspaceKey[];
    const left = here.filter((key) => !values.includes(key)) as PromptWorkspaceKey[];
    const moved = added.length > 0 ? added : left;
    const target = added.length > 0 ? pick.profile : STANDARD_PROMPT_PROFILE;
    const first = users.value.find((user) => user.key === moved[0]);
    if (first === undefined || (added.length === 0 && pick.profile === STANDARD_PROMPT_PROFILE)) {
      return;
    }
    await unlessRefused(() =>
      acts.act(
        assignPatch(moved, target),
        t().moved(first.name, profileName(target, profiles.value)),
        ROLLBACK,
      ),
    );
  }

  return { removing, onAct, remove, setUsers };
}

/**
 * The state and actions of the «Промти» section: what it shows (`usePromptsView`), what the text field and the switches do
 * (`useTextActs`, `useSwitchActs`) and the acts on profiles (`useProfileMake`, `useProfileMove`), with the keys of the field.
 */
export function usePrompts() {
  const view = usePromptsView();
  const text = useTextActs(view);
  const make = useProfileMake(view);
  const profile = useProfileMove(view, make);
  const { pick, profiles, assign, users, current, draft, onPc } = view;

  const moveModel = computed<readonly string[]>({
    get: () => view.onThis.value.map((user) => user.key),
    set: (values) => {
      void profile.setUsers(values);
    },
  });

  /** Focus left the text field: commits, but not when the window lost focus (Alt+Tab). */
  function onFocusOut(event: FocusEvent): void {
    if (focusLeft(event)) {
      void text.commit();
    }
  }

  /** Esc in the text field: takes an unsent edit back and keeps the page open; with nothing to take back it lets the window close. */
  function onEscape(event: KeyboardEvent): void {
    if (current.value !== undefined && draft.value !== current.value.text) {
      draft.value = current.value.text;
      event.preventDefault();
    }
  }

  return {
    ...view,
    ...text,
    ...useSwitchActs(view),
    ...make,
    ...profile,
    moveModel,
    onFocusOut,
    onEscape,
    canReset: computed(() => onPc.value && canReset(current.value)),
    sentence: computed(() =>
      sentenceOf(pick.place, view.route.value, assistantIsSet(view.settings.data.value?.llm)),
    ),
    line: computed(() =>
      usersLine(usersOf(users.value, assign.value, pick.profile).map((user) => user.name)),
    ),
    profileRows: computed(() => profileEntries(profiles.value, pick.profile, onPc.value)),
    workspaceRows: computed(() =>
      workspaceEntries(users.value, assign.value, profiles.value, pick.profile),
    ),
    profileValue: computed<string>({
      get: () => pick.profile,
      set: (value) => {
        if (profileActOf(value) === null) {
          pick.profile = value as PromptProfileId;
        }
      },
    }),
  };
}
