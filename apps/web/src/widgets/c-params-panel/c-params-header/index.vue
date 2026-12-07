<script setup lang="ts">
import { PROFILE_NAME_MAX } from '@onart/contracts';
import { computed, nextTick, ref, watch } from 'vue';

import { useFrameStore } from '../../../entities/frame/index.ts';
import {
  profileMeta,
  RECOMMENDED_ROW,
  recommendedEntries,
  useComposer,
  useDraftStore,
  useRecommendedLoras,
} from '../../../features/compose/index.ts';
import {
  arrowOf,
  isEnter,
  isEscape,
  nameTaken,
  profileKeys,
  shortcutKeys,
} from '../../../shared/lib/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CDropZone, CIconButton, CMenu } from '../../../shared/ui/index.ts';
import CProfilePage from './c-profile-page/index.vue';

import type { MenuEntry } from '../../../shared/ui/index.ts';
import type { FrameId } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/** The most characters of a profile name (the studio's limit). */
const NAME_MAX = PROFILE_NAME_MAX;
/** The menu's least width: the head is narrower at 340, and an own name beside its facts needs this much. */
const MENU_MIN = 400;
/** The back row of an own profile's page (a long press, the row's arrow or →). */
const BACK = 'back';
/** The start of the value of a built-in row's «Дублювати» (`copy:<name>`). */
const COPY = 'copy:';

/**
 * The panel's header: the active profile's name is the
 * title; on a built-in profile and on «Свій» it is also the field that saves a new profile, on an own profile it is the menu's trigger with no
 * field (an own profile is renamed on its page only). The two trailing slots never change size. The first holds
 * ✓ «Зберегти зміни» while a value of an own profile is changed (the primary tone, no fill: it may wait a
 * whole session beside «Згенерувати») and stands empty otherwise; the head draws no trash, an own profile is
 * deleted from its page in the menu (its «Видалити» button). The second holds
 * the chevron that opens the profile menu (Вбудовані / Мої, each row with its mark, long side, steps and Alt+1…9; a built-in row ends
 * with «Дублювати», an own row with the arrow to its actions); it is always there, apart from one moment: a name is typed (on a built-in profile
 * or on «Свій» ✓ or Enter saves a new profile) and the white ✓ takes the slot.
 * A changed own profile keeps its name in the secondary tone; choosing it again drops the changes. The
 * wheel over the name switches profiles only while it holds the focus (the panel scrolls otherwise), Esc drops the typed name. The menu hangs from the whole head, not the
 * chevron: its right edge is the head's, and it is as wide as the head, at least `MENU_MIN`, so an own profile's
 * name shows in full beside its long side, steps and keycaps. The head takes the focus a closed menu gives back
 * and hands it on to the chevron. A press on a row applies the profile at once; on an own row a right click, a long press (the phone's
 * sheet), the row's arrow or → open that profile's page (`c-profile-page`) under a back row of three separate things, the profile's name
 * field between a back square and a ✓ ([← · name · ✓]; the ✓ shows while the name or the page's draft of values differs from what is stored,
 * and Enter or ✓ saves both and the focus stays in the field; the name is in the secondary tone while the draft waits) — «Застосувати», «Дублювати», «Перейменувати», red «Видалити»
 * (with «Скасувати») and its values — so a long press never replaces the panel's numbers by itself. A built-in row has no page, only
 * its «Дублювати», which saves its numbers as a new own profile (not applied) and opens that profile's page with its name selected.
 * Esc (on a name nobody changed too) and ← on the page go back to the list, the focus on the profile's row.
 */
const composer = useComposer();
const draft = useDraftStore();
const applyRecommended = useRecommendedLoras(composer);
const frames = useFrameStore();

/**
 * Frames dropped on the head (a quiet labelled target): the parameters of the frame the drag started on go into the
 * panel (the panel answers the `params` intent); a drop with no named frame takes the first.
 */
function onFrames(ids: FrameId[], grabbed?: FrameId): void {
  const id = grabbed ?? ids[0];
  if (id !== undefined) {
    frames.emit({ kind: 'params', id });
  }
}

const input = ref<HTMLInputElement | null>(null);
const titleButton = ref<HTMLButtonElement | null>(null);
const typed = ref<string | null>(null);
const menuOpen = ref(false);
const menuSlot = ref<HTMLElement | null>(null);
const menu = ref<InstanceType<typeof CMenu> | null>(null);
const head = ref<HTMLElement | null>(null);
/** The head: the menu hangs from its box (a closed menu gives it the focus, which goes on to the slot's button). */
const menuAnchor = ref<HTMLElement | null>(null);

const choice = computed(() => composer.choice.value);
const custom = computed(() => composer.custom.value);
const changed = computed(() => composer.changed.value);
const title = computed(() => choice.value?.label ?? '');
const shown = computed(() => typed.value ?? (custom.value ? '' : title.value));
const placeholder = computed(() => (custom.value ? t().profile.custom : title.value));
const name = computed(() => (typed.value ?? '').trim());
const dirty = computed(() => name.value !== '' && (custom.value || name.value !== title.value));
const saves = computed(() => changed.value && !dirty.value);
/** An own profile's name is the menu's trigger, not a field (it is renamed on its page). */
const titled = computed(() => choice.value?.own === true && !custom.value);

/** The names of the model's other saved profiles (the studio's compare), `except` the one being renamed: a name that is one of them is not saved. */
const takenBy = (except: string | null): ((name: string) => boolean) =>
  nameTaken(
    composer.saved.value
      .filter((one) => one.model === composer.info.value?.id && one.id !== except)
      .map((one) => one.name),
  );
/** The typed name is another profile's: the ✓ says so and nothing is saved. */
const clash = computed(() => dirty.value && takenBy(null)(name.value));

/** Which own profile's page the menu shows, or null for the list. */
const pageOf = ref<string | null>(null);
/** The page (its draft of values and its `save`), while the menu shows one. */
const page = ref<InstanceType<typeof CProfilePage> | null>(null);
/** The page's draft differs from the stored profile: the back row's ✓ waits for it. */
const pageDirty = ref(false);

/** The list: a row per profile (a press applies it); a built-in row ends with «Дублювати», an own row with the arrow to its page. */
function listEntries(): MenuEntry[] {
  const all = composer.choices.value;
  const row = (index: number): MenuEntry => {
    const item = all[index];
    const own = item?.own === true;
    const keys = profileKeys(index);
    return {
      value: item?.key ?? '',
      label: item?.label ?? '',
      ...(item === undefined ? {} : { icon: item.icon }),
      meta: item === undefined ? [] : profileMeta(item),
      ...(own
        ? { more: 'page' as const }
        : {
            trail: {
              value: `${COPY}${item?.key ?? ''}`,
              icon: 'duplicate' as const,
              label: w().common.duplicate,
              quiet: true,
              keep: true,
            },
          }),
      ...(keys === undefined ? {} : { kbd: keys }),
    };
  };
  const built = all.flatMap((item, index) => (item.own ? [] : [row(index)]));
  const own = all.flatMap((item, index) => (item.own ? [row(index)] : []));
  return [
    { head: t().profile.builtin },
    ...built,
    ...(own.length > 0 ? ['sep' as const, { head: t().profile.mine }, ...own] : []),
    ...recommendedEntries(draft.loras.length > 0, t().profile.loraRecommended),
  ];
}

/** The back row's ✓: the page's draft of values, then the name when it changed. */
async function savePage(key: string, stored: string, name: string): Promise<boolean> {
  if (!((await page.value?.save()) ?? true)) {
    return false;
  }
  return name === stored ? true : composer.renameProfile(name, key);
}

/** The entries above an own profile's page: the back row, whose label is the profile's name field. */
function pageEntries(key: string, label: string): MenuEntry[] {
  return [
    {
      value: BACK,
      label,
      icon: 'back',
      action: true,
      keep: true,
      field: {
        label: t().profile.name,
        maxlength: NAME_MAX,
        check: w().web.features.frameActions.verbKeep,
        save: (name) => savePage(key, label, name),
        pending: pageDirty.value,
        taken: takenBy(key),
      },
    },
  ];
}

/** The own profile whose page is shown; undefined for the list (and once the profile is gone). */
const pageProfile = computed(() =>
  pageOf.value === null
    ? undefined
    : composer.choices.value.find((one) => one.key === pageOf.value && one.own),
);

const entries = computed<MenuEntry[]>(() =>
  pageProfile.value === undefined
    ? listEntries()
    : pageEntries(pageProfile.value.key, pageProfile.value.label),
);

function openMenu(): void {
  menuAnchor.value = head.value;
  menuOpen.value = true;
}

// the menu gives the focus back to its anchor, the head, which is no control: the chevron (or ✓) takes it
watch(menuOpen, (isOpen) => {
  if (!isOpen) {
    // a menu that is closed starts at the list next time
    pageOf.value = null;
    void nextTick(() => {
      if (document.activeElement === head.value) {
        menuSlot.value?.querySelector('button')?.focus({ preventScroll: true });
      }
    });
  }
});

function toggleMenu(): void {
  if (menuOpen.value) {
    menuOpen.value = false;
  } else {
    openMenu();
  }
}

function onInput(event: Event): void {
  typed.value = (event.target as HTMLInputElement).value;
}

function onFocus(): void {
  menuOpen.value = false;
  typed.value ??= custom.value ? '' : title.value;
  void nextTick(() => input.value?.select());
}

function stopEditing(): void {
  typed.value = null;
  input.value?.blur();
}

async function apply(): Promise<void> {
  if (!dirty.value || clash.value) {
    return;
  }
  if (await composer.saveProfile(name.value)) {
    stopEditing();
  }
}

/** Shows the list (`key` null) or the page of profile `key`, and puts the focus on the row `focus` (the first usable one without it). */
async function show(key: string | null, focus?: string): Promise<void> {
  pageOf.value = key;
  await nextTick();
  if (focus === undefined) {
    menu.value?.focusInitial();
  } else {
    menu.value?.focusRow(focus);
  }
}

/** Shows the page of the copy `key` with its name selected: the new name is the first thing to change. */
async function openCopy(key: string): Promise<void> {
  pageOf.value = key;
  await nextTick();
  focusName();
}

/** Focuses the name in the page's back row and selects it. */
function focusName(): void {
  menu.value?.focusField(BACK);
}

/** Copies the built-in profile `key` (the copy is not applied) and shows the copy's page. */
async function duplicate(key: string): Promise<void> {
  const created = await composer.duplicateProfile(key);
  if (created !== null && menuOpen.value) {
    await openCopy(created);
  }
}

/** An own row asked for its page (a right click, a long press, its arrow). */
function onAsk(value: string): void {
  if (composer.choices.value.some((one) => one.key === value && one.own)) {
    void show(value);
  }
}

/** → into a profile's page, ← back to the list. */
function onRowKey(key: string, value: string): void {
  if (key === 'left' && pageOf.value !== null) {
    void show(null, pageOf.value);
  } else if (key === 'right') {
    onAsk(value);
  }
}

/** The list again, the focus on the row of the profile the page was of. */
function backToList(): void {
  void show(null, pageOf.value ?? undefined);
}

// a page whose profile is gone (deleted from it, or elsewhere) gives way to the list
watch(pageProfile, (profile) => {
  if (profile === undefined) {
    pageOf.value = null;
  }
});

// no page, no draft: a page that closes or gives way to another takes its draft with it
watch(pageOf, () => {
  pageDirty.value = false;
});

function onAction(value: string): void {
  if (pageProfile.value === undefined) {
    if (value === RECOMMENDED_ROW) {
      void applyRecommended();
    } else if (value.startsWith(COPY)) {
      void duplicate(value.slice(COPY.length));
    }
  } else if (value === BACK) {
    backToList();
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (arrowOf(event) === 'down') {
    event.preventDefault();
    openMenu();
  } else if (isEnter(event)) {
    event.preventDefault();
    void apply();
  } else if (isEscape(event)) {
    event.preventDefault();
    event.stopPropagation();
    stopEditing();
  }
}

function onBlur(): void {
  // a name that was not applied is dropped; the ✓ keeps focus on mousedown so its click still lands
  if (!dirty.value) {
    typed.value = null;
  }
}

/** ↓ on the title button opens the menu, as it does on the field. */
function onTriggerKey(event: KeyboardEvent): void {
  if (arrowOf(event) === 'down') {
    event.preventDefault();
    openMenu();
  }
}

function onWheel(event: WheelEvent): void {
  if (document.activeElement !== input.value && document.activeElement !== titleButton.value) {
    return;
  }
  event.preventDefault();
  typed.value = null; // the name being typed gives way to the profile the wheel lands on
  composer.stepProfile(event.deltaY > 0 ? 1 : -1);
}

function pick(value: string | readonly string[] | null): void {
  if (typeof value === 'string') {
    typed.value = null;
    composer.selectProfile(value);
  }
}
</script>

<template>
  <c-drop-zone
    class="c-params-header-zone"
    :accepts="['frame']"
    :label="w().web.features.frameActions.rows.params"
    @frames="onFrames"
  >
    <header ref="head" class="c-params-header" tabindex="-1">
      <button
        v-if="titled"
        ref="titleButton"
        type="button"
        :value="title"
        class="c-params-header__name c-params-header__name_trigger"
        :class="{ 'c-params-header__name_changed': changed }"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        @click="toggleMenu"
        @keydown="onTriggerKey"
        @wheel="onWheel"
      >
        {{ title }}
      </button>
      <input
        v-else
        ref="input"
        class="c-params-header__name"
        :class="{ 'c-params-header__name_changed': changed && typed === null }"
        :value="shown"
        :placeholder="placeholder"
        :maxlength="NAME_MAX"
        :aria-label="t().profile.name"
        :aria-invalid="clash ? 'true' : undefined"
        autocomplete="off"
        spellcheck="false"
        @input="onInput"
        @focus="onFocus"
        @blur="onBlur"
        @keydown="onKeydown"
        @wheel="onWheel"
      />
      <span class="c-params-header__slot">
        <c-icon-button
          v-if="saves"
          bright
          icon="check"
          :label="t().profile.saveChanges"
          @click="() => void composer.updateProfile()"
        />
      </span>
      <span ref="menuSlot" class="c-params-header__slot">
        <c-icon-button
          v-if="dirty"
          :primary="!clash"
          :icon="clash ? 'alert' : 'check'"
          :label="t().profile.save"
          :kbd="clash ? undefined : shortcutKeys('control.confirm')"
          :reason="clash ? w().common.nameTaken : undefined"
          @mousedown.prevent
          @click="() => void apply()"
        />
        <c-icon-button v-else icon="chevron-down" :label="t().profile.menu" @click="toggleMenu" />
      </span>
      <c-menu
        ref="menu"
        v-model:open="menuOpen"
        :model-value="custom || changed ? null : (choice?.key ?? null)"
        :anchor="menuAnchor"
        :entries="entries"
        :step-back="pageProfile !== undefined"
        align="end"
        :min-width="MENU_MIN"
        keep=".c-toast, .c-menu"
        @update:model-value="pick"
        @action="onAction"
        @back="backToList"
        @ask="onAsk"
        @rowkey="onRowKey"
      >
        <template v-if="pageProfile !== undefined" #page>
          <c-profile-page
            ref="page"
            :key="pageProfile.key"
            :profile-key="pageProfile.key"
            @back="backToList"
            @rename="focusName"
            @applied="menuOpen = false"
            @open="(key) => void openCopy(key)"
            @dirty="(now) => (pageDirty = now)"
          />
        </template>
      </c-menu>
    </header>
  </c-drop-zone>
</template>

<style lang="sass" scoped>
// the drop target around the head keeps the head's place in the panel's column
.c-params-header-zone
  flex: none

// the side panels' one head (`+panel-head`): «Колекції» and «Налаштування» stand on the same line
.c-params-header
  +panel-head

// the name is the title and the rename field in one: borderless, the title type, always the primary tone
.c-params-header__name
  +field(title)
  flex: 1
  height: row-h(icon-btn)
  padding: 0
  margin-right: space(2)

// at rest a name that does not fit ends in «…» instead of being cut against the slots; typing shows it whole
.c-params-header__name:not(:focus)
  text-overflow: ellipsis

// an own profile's name opens the menu: the title's type on a button, left-aligned and cut with «…», no field
.c-params-header__name_trigger
  +truncate
  text-align: left
  cursor: pointer

.c-params-header__name::placeholder
  +tone(1)

// an own profile with unsaved changes: its name steps down a tone, nothing moves
.c-params-header__name_changed
  +tone(2)

.c-params-header__slot
  display: inline-flex
  flex: none
  width: row-h(icon-btn)
  height: row-h(icon-btn)
</style>
