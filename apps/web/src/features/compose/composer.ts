import { profileCopyName } from '@onart/contracts';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { computed, inject, provide, watch } from 'vue';

import { bentText } from '../../entities/frame/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { conflictLine, errorCode, errorReason } from '../../shared/lib/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { quiet } from './draft-burst.ts';
import { useDraftStore } from './draft-store.ts';
import { errorToast } from './error-text.ts';
import { draftMode } from './mode.ts';
import { switchModel } from './model-switch.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  profileDeleteFlips,
  profileRenameFlips,
  profileSaveFlips,
  profileUpdateFlips,
  recordProfileAct,
} from './profile-acts.ts';
import {
  defaultProfile,
  isCustom,
  profileChoices,
  profileCopyValues,
  profileValuesOf,
} from './profiles.ts';

import type { ErrorToast } from './error-text.ts';
import type { ModeChoice } from './mode.ts';
import type { ProfileIo } from './profile-acts.ts';
import type { PanelValues, ProfileChoice } from './profiles.ts';
import type { ModelInfo, ProfileSaveInput, ProfileValues, SavedProfile } from '@onart/contracts';
import type { ComputedRef, InjectionKey } from 'vue';

/** What the parameters panel reads and does, built once by the panel and shared with everything inside it. */
export interface Composer {
  /** Every registered model; undefined while `models.list` loads. */
  models: ComputedRef<readonly ModelInfo[] | undefined>;
  /** True while `models.list` has not answered. */
  loading: ComputedRef<boolean>;
  /** True when `models.list` failed and there is no list to show. */
  failed: ComputedRef<boolean>;
  retry: () => void;
  /** The model in use; none while the draft's model is away. */
  info: ComputedRef<ModelInfo | undefined>;
  /** The draft's model is not listed while others are (`modelAway`): the panel says it is unavailable. */
  away: ComputedRef<boolean>;
  /** The profile menu: the built-in profiles, then the user's own. */
  choices: ComputedRef<ProfileChoice[]>;
  /** The profile the panel started from. */
  choice: ComputedRef<ProfileChoice | undefined>;
  /** The user's saved profiles of every model, as `profiles.list` has them now. */
  saved: ComputedRef<readonly SavedProfile[]>;
  /** What the flips of a profile's row need (an own profile's page records its undo row with them). */
  profileIo: ProfileIo;
  /** The panel has left a built-in profile: the header says «Свій» and ✓ saves a new profile. */
  custom: ComputedRef<boolean>;
  /** The panel has left one of the user's own profiles: the header keeps its name and ✓ saves the changes into it. */
  changed: ComputedRef<boolean>;
  /** The panel as plain numbers, for comparing with a profile and saving from. */
  panel: ComputedRef<PanelValues>;
  /** The mode the references (and the base's painted area) pick, and how many of them it uses. */
  mode: ComputedRef<ModeChoice | null>;
  selectModel: (id: string) => void;
  selectProfile: (key: string) => void;
  /** The next (`1`) or previous (`-1`) profile, wrapping; Alt+1…9 and the wheel use these. */
  stepProfile: (delta: number) => void;
  selectProfileAt: (index: number) => void;
  /** Opens or closes the negative prompt (cfg follows the profile). */
  setNegative: (on: boolean) => void;
  /** Saves the panel as a new profile of this model with `name` and switches to it; false when it failed. */
  saveProfile: (name: string) => Promise<boolean>;
  /** Writes the panel into the own profile in use (`profiles.update`) and toasts with «Скасувати» (the old values go back); false when it failed. */
  updateProfile: () => Promise<boolean>;
  /**
   * Saves a copy of the profile `key` (a built-in one's numbers, or an own one's stored values, never the panel's) as a new own
   * profile named «<name> копія» (then «копія 2» …) and answers its key; null when it failed. The copy is not applied. `values` are
   * the numbers to keep instead of the stored ones (an own profile's page with a draft that is not saved yet).
   */
  duplicateProfile: (key: string, values?: ProfileValues) => Promise<string | null>;
  /** Renames the own profile `key` (the one in use without it); false when it failed. */
  renameProfile: (name: string, key?: string) => Promise<boolean>;
  /** Deletes the own profile `key` (the one in use without it) and offers «Скасувати». */
  deleteProfile: (key?: string) => Promise<void>;
}

const COMPOSER: InjectionKey<Composer> = Symbol('composer');

/** The profile an unknown or deleted key falls back to: the model's default. */
const fallbackChoice = (
  info: ModelInfo,
  choices: readonly ProfileChoice[],
): ProfileChoice | undefined =>
  choices.find((entry) => entry.key === defaultProfile(info).name) ?? choices[0];

/** A saved profile's key is its id (`prf_…`); a built-in profile's key is its name. */
const isSavedKey = (key: string | null): boolean => key?.startsWith('prf_') === true;

/**
 * Whether the draft's model is away: the list names other models but not it (its model root is offline, or the files are gone). The
 * draft keeps its model's id then and the panel says the model is unavailable; it comes back with the drive.
 */
function modelAway(models: readonly ModelInfo[] | undefined, id: string | null): boolean {
  return (
    id !== null &&
    models !== undefined &&
    models.length > 0 &&
    !models.some((model) => model.id === id)
  );
}

/**
 * The model in use: the one the draft names, else the studio's default (`models.list` marks it, the SPA does not guess). A draft whose model
 * is away (`modelAway`) has none: it never moves to another model by itself.
 */
export function modelInUse(
  models: readonly ModelInfo[] | undefined,
  id: string | null,
): ModelInfo | undefined {
  if (modelAway(models, id)) {
    return undefined;
  }
  return (
    models?.find((model) => model.id === id) ?? models?.find((model) => model.default === true)
  );
}

/**
 * The panel's read side: `models.list` and `profiles.list`, the model and profile in use, whether the
 * panel left its profile, the mode the references pick. It also settles the draft on a model and a
 * profile once the lists arrive, and again when a profile it stands on is deleted elsewhere.
 */
function useComposerData() {
  const { orpc } = useStudioApi();
  const draft = useDraftStore();
  const modelsQuery = useQuery(orpc.models.list.queryOptions());
  const profilesQuery = useQuery(orpc.profiles.list.queryOptions({ input: {} }));

  const models = computed(() => modelsQuery.data.value);
  // the model in use, else the studio's default: `models.list` marks it, the SPA does not guess
  const info = computed(() => modelInUse(models.value, draft.modelId));
  const saved = computed<readonly SavedProfile[]>(() => profilesQuery.data.value ?? []);
  const choices = computed(() =>
    info.value === undefined ? [] : profileChoices(info.value, saved.value),
  );
  const choice = computed(() => choices.value.find((entry) => entry.key === draft.profileKey));
  const panel = computed<PanelValues>(() => ({
    steps: draft.steps,
    cfg: draft.cfg,
    negativeOn: draft.negativeOn,
    // a model without `limits` has no size row: its size is not part of the comparison
    size: info.value?.limits === undefined ? undefined : draft.size,
    base: info.value?.limits === undefined ? undefined : draft.sizeBase,
    sampler: draft.sampler,
    scheduler: draft.scheduler,
    params: draft.params,
    loras: draft.loras,
  }));
  const left = computed(() => choice.value !== undefined && isCustom(panel.value, choice.value));
  // an own profile keeps its name and saves in place; a built-in one becomes «Свій» and saves a new profile
  const custom = computed(() => left.value && choice.value?.own !== true);
  const changed = computed(() => left.value && choice.value?.own === true);
  const mode = computed(() => (info.value === undefined ? null : draftMode(info.value, draft)));

  watch(
    // a clean panel that comes on screen (another workspace shows) is settled as the first one was
    [info, choices, () => profilesQuery.isSuccess.value, () => draft.waiting, () => draft.panelId],
    () => {
      const model = info.value;
      const start = model === undefined ? undefined : fallbackChoice(model, choices.value);
      // the studio's draft of this workspace is on its way: its model, not the default, is the start
      if (draft.waiting || model === undefined || start === undefined) {
        return;
      }
      if (draft.modelId !== model.id) {
        quiet(() => {
          draft.selectModel(model, start);
        });
      } else if (
        choice.value === undefined &&
        (profilesQuery.isSuccess.value || !isSavedKey(draft.profileKey))
      ) {
        quiet(() => {
          draft.applyProfile(start, model);
        });
      }
    },
    { immediate: true },
  );

  return { modelsQuery, models, info, saved, choices, choice, panel, custom, changed, mode };
}

type ComposerData = ReturnType<typeof useComposerData>;

/** What the profile calls share: the client, refreshing the list, and the toast text of a refused name. */
function useProfileCalls({ saved, choice, info }: Pick<ComposerData, 'saved' | 'choice' | 'info'>) {
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();
  const draft = useDraftStore();
  const refresh = (): Promise<void> =>
    queryClient.invalidateQueries({ queryKey: orpc.profiles.key() });
  const conflict = (error: unknown, fallback: string): ErrorToast => {
    if (errorCode(error) !== 'CONFLICT') {
      return errorToast(error, fallback);
    }
    // a profile from the anonymous session is refused for its own reason, not for a taken name
    const reason = errorReason(error);
    return {
      text:
        reason === 'anonymous'
          ? (conflictLine(reason) ?? w().common.nameTaken)
          : w().common.nameTaken,
      failed: false,
    };
  };
  /** The saved profile `key`, else the one the panel stands on; undefined on a built-in one. */
  const ownRow = (key?: string): SavedProfile | undefined => {
    const id = key ?? (choice.value?.own === true ? choice.value.key : undefined);
    return saved.value.find((row) => row.id === id);
  };
  /** What the flips of a profile row need: the panel moves off a profile that is gone (to the model's default), or onto one that is back. */
  const io: ProfileIo = {
    client,
    refresh,
    leave: (id) => {
      const model = info.value;
      if (model === undefined || draft.profileKey !== id) {
        return;
      }
      const rest = profileChoices(
        model,
        saved.value.filter((profile) => profile.id !== id),
      );
      const start = fallbackChoice(model, rest);
      if (start !== undefined) {
        quiet(() => {
          draft.applyProfile(start, model);
        });
      }
    },
    stand: (id, model) => {
      if (draft.modelId !== model) {
        return;
      }
      quiet(() => {
        draft.profileKey = id;
      });
    },
  };
  return { client, refresh, conflict, ownRow, io };
}

/** The profile toasts' words, read in the current language. */
const profileWords = () => w().web.features.compose.profile;

/** Saving, updating and duplicating the user's profiles (`profiles.save|update`), each with its toast and its row of the action history. */
function useProfileSaves(data: ComposerData) {
  const { info, saved, choice, panel } = data;
  const { client, refresh, conflict, ownRow, io } = useProfileCalls(data);

  /** Saves `input` as a new profile, makes the panel stand on it (unless `stand` is false) and answers it; a refusal is a toast and null. */
  async function saveNew(input: ProfileSaveInput, stand = true): Promise<SavedProfile | null> {
    try {
      const created = await client.profiles.save(input);
      await refresh();
      if (stand) {
        io.stand(created.id, input.model);
      }
      return created;
    } catch (error) {
      showToast(conflict(error, w().web.features.compose.profile.notSaved));
      return null;
    }
  }

  async function saveProfile(name: string): Promise<boolean> {
    if (info.value === undefined || choice.value === undefined) {
      return false;
    }
    const input: ProfileSaveInput = {
      model: info.value.id,
      name,
      values: profileValuesOf(panel.value, choice.value),
    };
    const created = await saveNew(input);
    if (created === null) {
      return false;
    }
    showToast({
      text: w().web.features.compose.profile.saved(created.name),
      mark: 'profile' as const,
      ...profileSaveFlips(io, created, input),
    });
    return true;
  }

  async function updateProfile(): Promise<boolean> {
    const row = ownRow();
    if (row === undefined || choice.value === undefined) {
      return false;
    }
    try {
      await client.profiles.update({
        id: row.id,
        values: profileValuesOf(panel.value, choice.value),
      });
      await refresh();
      showToast({
        text: w().web.features.compose.profile.updated(row.name),
        mark: 'profile' as const,
        ...profileUpdateFlips(io, row, row.values),
      });
      return true;
    } catch (error) {
      showToast(errorToast(error, w().web.features.compose.profile.changesNotSaved));
      return false;
    }
  }

  async function duplicateProfile(key: string, values?: ProfileValues): Promise<string | null> {
    const source = data.choices.value.find((one) => one.key === key);
    const model = info.value;
    if (model === undefined || source === undefined) {
      return null;
    }
    const names = saved.value.filter((one) => one.model === model.id).map((one) => one.name);
    const input: ProfileSaveInput = {
      model: model.id,
      name: profileCopyName(source.label, names, w().web.features.compose.copySuffix),
      values: values ?? profileCopyValues(source),
    };
    const created = await saveNew(input, false);
    if (created === null) {
      return null;
    }
    recordProfileAct(profileWords().saved(created.name), profileSaveFlips(io, created, input));
    return created.id;
  }

  return { saveProfile, updateProfile, duplicateProfile };
}

/** Renaming and deleting the user's own profiles (`profiles.rename|delete`), each a row of the action history. */
function useProfileEdits(data: ComposerData) {
  const { client, refresh, conflict, ownRow, io } = useProfileCalls(data);
  const { info } = data;

  async function renameProfile(name: string, key?: string): Promise<boolean> {
    const row = ownRow(key);
    if (row === undefined) {
      return false;
    }
    try {
      await client.profiles.rename({ id: row.id, name });
      await refresh();
    } catch (error) {
      showToast(conflict(error, w().web.features.compose.profile.notRenamed));
      return false;
    }
    if (name !== row.name) {
      recordProfileAct(w().web.features.compose.profile.renamed(name), profileRenameFlips(io, row));
    }
    return true;
  }

  async function deleteProfile(key?: string): Promise<void> {
    const row = ownRow(key);
    if (info.value === undefined || row === undefined) {
      return;
    }
    try {
      await client.profiles.delete({ id: row.id });
    } catch (error) {
      showToast(errorToast(error, w().web.features.compose.profile.notDeleted));
      return;
    }
    // the panel keeps its numbers, it just stands on the model's default profile again
    io.leave(row.id);
    await refresh();
    showToast({
      text: w().web.features.compose.profile.deleted(row.name),
      mark: 'profile' as const,
      ...profileDeleteFlips(io, row),
    });
  }

  return { renameProfile, deleteProfile };
}

/**
 * Builds the composer of the parameters panel over the draft and publishes it to everything below the
 * calling component (`useComposer`): the read side of `useComposerData`, the profile library, and the
 * switching of model and profile, which Alt+1…9, the wheel and the menu share.
 */
export function provideComposer(): Composer {
  const data = useComposerData();
  const library = { ...useProfileSaves(data), ...useProfileEdits(data) };
  const { io: profileIo } = useProfileCalls(data);
  const draft = useDraftStore();
  const { modelsQuery, models, info, choices, choice, panel, custom, changed, mode } = data;

  function selectModel(id: string): void {
    const model = models.value?.find((candidate) => candidate.id === id);
    const start =
      model === undefined
        ? undefined
        : fallbackChoice(model, profileChoices(model, data.saved.value));
    if (model !== undefined && start !== undefined && model.id !== draft.modelId) {
      switchModel(draft, model, start);
    }
  }

  function selectProfile(key: string): void {
    const target = choices.value.find((entry) => entry.key === key);
    if (target !== undefined && info.value !== undefined) {
      draft.applyProfile(target, info.value);
      if (target.bent === true) {
        showToast({ text: bentText() });
      }
    }
  }

  function selectProfileAt(index: number): void {
    const target = choices.value[index];
    if (target !== undefined) {
      selectProfile(target.key);
    }
  }

  function stepProfile(delta: number): void {
    const count = choices.value.length;
    const at = choices.value.findIndex((entry) => entry.key === draft.profileKey);
    if (count > 0) {
      selectProfileAt((((at + delta) % count) + count) % count);
    }
  }

  const composer: Composer = {
    models,
    loading: computed(() => modelsQuery.isPending.value),
    // a refetch that failed (the backend is gone) leaves the list the panel already has: the fields stay
    failed: computed(() => modelsQuery.isError.value && modelsQuery.data.value === undefined),
    retry: () => void modelsQuery.refetch(),
    info,
    away: computed(() => modelAway(models.value, draft.modelId)),
    choices,
    choice,
    saved: data.saved,
    profileIo,
    custom,
    changed,
    panel,
    mode,
    selectModel,
    selectProfile,
    stepProfile,
    selectProfileAt,
    setNegative: (on) => {
      if (choice.value !== undefined) {
        draft.setNegativeOn(on, choice.value);
      }
    },
    ...library,
  };
  provide(COMPOSER, composer);
  return composer;
}

/** The composer of the panel above; throws outside it. */
export function useComposer(): Composer {
  const composer = inject(COMPOSER);
  if (composer === undefined) {
    throw new Error('useComposer: no parameters panel above this component');
  }
  return composer;
}
