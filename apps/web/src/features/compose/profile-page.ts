import { mergeProfileValues } from '@onart/contracts';
import { useQueryClient } from '@tanstack/vue-query';
import { onBeforeUnmount, readonly, ref, watch } from 'vue';

import { heldToRange, profileCells, profileRanges } from '../../entities/diffusion/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { showToast } from '../../shared/ui/index.ts';
import { useComposer } from './composer.ts';
import { quiet } from './draft-burst.ts';
import { useDraftStore } from './draft-store.ts';
import { errorToast } from './error-text.ts';
import { profileUpdateFlips, recordProfileAct } from './profile-acts.ts';
import { profileChoices, profileFieldValues } from './profiles.ts';
import { w } from '../../shared/i18n/index.ts';

import type { Composer } from './composer.ts';
import type { ProfileField } from './profiles.ts';
import type {
  ModelInfo,
  ModelProfileInfo,
  ProfileValues,
  ProfileValuesPatch,
  SavedProfile,
} from '@onart/contracts';
import type { QueryClient } from '@tanstack/vue-query';
import type { DeepReadonly, Ref } from 'vue';

/** The word of the second cfg slider: the strength a profile runs at while the negative prompt is on. */
export const cfgWithNegative = (): string => w().web.features.compose.profile.cfgWithNegative;

/** A plain copy of values that may be a reactive proxy. */
const plain = (values: ProfileValues): ProfileValues =>
  JSON.parse(JSON.stringify(values)) as ProfileValues;

/**
 * `values` with its steps, cfg and size held to the model's ranges: a profile stored beyond one is written at the bound once it is
 * saved. A fixed range the editor does not draw holds its one value too (the value that runs), so a number stored before the model
 * fixed it never blocks a save; the cfg with the negative of a model that takes none stays as it is stored.
 */
function heldValues(values: ProfileValues, info: ModelInfo | undefined): ProfileValues {
  if (info === undefined) {
    return values;
  }
  const cells = profileCells(info);
  const ranges = profileRanges(info);
  return {
    ...values,
    steps: heldToRange(ranges.steps, values.steps),
    cfg: heldToRange(info.cfg, values.cfg),
    ...(cells.cfg === null || !cells.cfgWithNegative
      ? {}
      : { cfgWithNegative: heldToRange(cells.cfg, values.cfgWithNegative) }),
    ...(ranges.side === null || values.longSide === undefined
      ? {}
      : { longSide: heldToRange(ranges.side, values.longSide) }),
  };
}

const same = (a: ProfileValues, b: ProfileValues): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The studio refused a write: a toast says so, the list is read again, and the save answers false. */
async function refused(composer: Composer, error: unknown): Promise<false> {
  showToast(errorToast(error, w().web.features.compose.profile.changesNotSaved));
  await composer.profileIo.refresh();
  return false;
}

/** Puts `values` into the profile `id` of every `profiles.list` the page's query cache holds, so the menu's numbers and «Свій» see them at once. */
function cacheValues(
  queryClient: QueryClient,
  orpc: ReturnType<typeof useStudioApi>['orpc'],
  id: string,
  values: ProfileValues,
): void {
  queryClient.setQueriesData<SavedProfile[]>(
    { queryKey: orpc.profiles.list.key({ type: 'query' }) },
    (rows) => rows?.map((one) => (one.id === id ? { ...one, values } : one)),
  );
}

/**
 * The panel takes `field` of the profile `row` as `stored` holds it (that field alone, so the user's other unsaved changes stay) when the
 * profile is the one in use.
 */
function followField(on: {
  composer: Composer;
  draft: ReturnType<typeof useDraftStore>;
  row: SavedProfile | undefined;
  stored: ProfileValues;
  field: ProfileField;
}): void {
  const { composer, draft, row, stored, field } = on;
  const info = composer.info.value;
  if (row === undefined || info === undefined || draft.profileKey !== row.id) {
    return;
  }
  const now = profileChoices(info, [{ ...row, values: stored }]).find((one) => one.key === row.id);
  if (now !== undefined) {
    quiet(() => {
      Object.assign(draft, profileFieldValues(now, info, draft.negativeOn, field));
    });
  }
}

/** An own profile's page, as its component uses it (`useProfilePage`). */
export interface ProfilePage {
  /** The values the page shows: the draft, the stored ones with every change laid over them. */
  values: Readonly<Ref<DeepReadonly<ProfileValues>>>;
  /** The built-in profile the profile was based on when the page opened: the slider notches and what a reset returns to. */
  base: ModelProfileInfo | undefined;
  /** Whether the draft differs from what the profile stores. */
  dirty: Readonly<Ref<boolean>>;
  /** Lays `patch` over the draft; nothing is written. `field` is what the panel follows once the draft is saved. */
  change: (field: ProfileField, patch: ProfileValuesPatch) => void;
  /** Writes the draft (`profiles.update`) and records one row of the history; true when there was nothing to write or it was written, false when the studio refused it (a toast says so). */
  save: () => Promise<boolean>;
  /** A plain copy of the draft, for a copy of the profile. */
  draft: () => ProfileValues;
  /** The profile is gone (deleted from the page): the draft is dropped and leaving says nothing. */
  drop: () => void;
}

/**
 * The page of the own profile `key` (docs «Профіль: сторінка»): its values are a draft, written by `save` alone (the page's ✓). A save
 * puts the values into the `profiles.list` cache (the menu's numbers and «Свій» see them), into the panel when this profile is the one in
 * use (the fields the draft changed, so the user's other unsaved changes stay) and into the studio, and records one row of the action
 * history («Профіль змінено»). Leaving the page (the component's unmount, whatever door it went out through) with a draft that is not saved
 * writes nothing and says «Зміни не збережено» with «Зберегти», which writes it. A refusal says «Зміни не збережено» and reads the list again.
 */
export function useProfilePage(key: string): ProfilePage {
  const composer = useComposer();
  const draft = useDraftStore();
  const { orpc, client } = useStudioApi();
  const queryClient = useQueryClient();

  const row = composer.saved.value.find((one) => one.id === key);
  let stored = plain(row?.values ?? { steps: 1, cfg: 1, cfgWithNegative: 1 });
  const base = composer.choices.value.find((one) => one.key === key)?.base;
  const shown = ref<ProfileValues>(plain(stored));
  const dirty = ref(false);
  const touched = new Set<ProfileField>();
  let gone = false;

  const follow = (field: ProfileField): void => {
    followField({ composer, draft, row, stored: plain(stored), field });
  };

  async function save(): Promise<boolean> {
    if (gone || row === undefined || !dirty.value) {
      return true;
    }
    const sent = plain(shown.value);
    const values = heldValues(sent, composer.info.value);
    const before = stored;
    try {
      await client.profiles.update({ id: row.id, values });
    } catch (error) {
      return refused(composer, error);
    }
    stored = values;
    // nothing typed while the write waited: the page reads what was written (a number held to the range)
    shown.value = same(shown.value, sent) ? plain(values) : shown.value;
    dirty.value = !same(shown.value, stored);
    cacheValues(queryClient, orpc, key, values);
    touched.forEach(follow);
    touched.clear();
    const name = composer.choices.value.find((one) => one.key === key)?.label ?? row.name;
    recordProfileAct(
      w().web.features.compose.profile.changed(name),
      profileUpdateFlips(composer.profileIo, row, before),
    );
    return true;
  }

  // the profile was written elsewhere (an agent's `onart profile set`, another tab): its event reads the list again and the page follows. A page
  // with nothing typed shows the new values; one with a draft keeps it over the new stored ones (its ✓ then writes the draft)
  watch(
    () => composer.saved.value.find((one) => one.id === key)?.values,
    (now) => {
      if (now === undefined || gone || same(plain(now), stored)) {
        return;
      }
      const clean = !dirty.value;
      stored = plain(now);
      if (clean) {
        shown.value = plain(stored);
      }
      dirty.value = !same(shown.value, stored);
    },
  );

  function change(field: ProfileField, patch: ProfileValuesPatch): void {
    shown.value = mergeProfileValues(shown.value, patch);
    touched.add(field);
    dirty.value = !same(shown.value, stored);
  }

  onBeforeUnmount(() => {
    if (dirty.value && !gone) {
      showToast({
        text: w().web.features.compose.profile.changesNotSaved,
        action: { label: w().web.features.compose.save, run: () => void save() },
      });
    }
  });

  return {
    values: readonly(shown),
    base,
    dirty: readonly(dirty),
    change,
    save,
    draft: () => plain(shown.value),
    drop: () => {
      gone = true;
    },
  };
}
