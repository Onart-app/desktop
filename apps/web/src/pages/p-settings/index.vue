<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import {
  noteSettingsKey,
  offerSectionKey,
  useSettingsNav,
  useSettingsNavStore,
  useSettingsSession,
} from '../../features/settings-nav/index.ts';
import { useRemoteRights } from '../../entities/settings/index.ts';
import {
  isEscape,
  isLoopbackHost,
  PHONE_QUERY,
  SETTINGS_LAYER,
  shortcutKeys,
  useMediaQuery,
} from '../../shared/lib/index.ts';
import { w } from '../../shared/i18n/index.ts';
import { CIconButton, CModalBox, setToastSurface } from '../../shared/ui/index.ts';
import { CSettingsNav } from '../../widgets/c-settings-nav/index.ts';
import CPcOnly from './c-pc-only/index.vue';
import { visibleSections } from './sections.ts';
import { passesToHistory, settingsModalKey } from './modal-keys.ts';

/**
 * The settings modal: a window over the page the user is on, as in Figma, addressed by
 * `?settings=<section>` (the app root mounts it, so the studio behind stays mounted). Desktop: a box up to 1200 wide and 1000 high (the viewport less 96 px of height when it is smaller)
 * in the middle of a half-dark backdrop — the section list on the left (the head «Налаштування», a row per
 * section), the section on the right (a head with the title and ×, then the section's widget, which scrolls
 * inside). Phone: full screen, the 48 px bar with ← and the title, then the list (`?settings=`) or a section; ←
 * goes section → list → page. A hidden or unknown section goes to the first on desktop. The window closes on Esc, ×, a
 * press that begins and ends on the backdrop, and Ctrl+, / the gear (`features/settings-nav` owns opening,
 * closing and the history rules). The shell is `c-modal-box`: the layer below the top bar, the backdrop, Tab, Esc, the focus given back
 * and the rule that every key stops there (so nothing behind acts on it) are its. The page adds what is its own: Ctrl+Z and Y pass
 * through (the action history), a key that falls outside the window is offered to the open section first (`useSectionKey`), Ctrl+, and
 * Ctrl+S (`settingsModalKey`), and while a viewer shows every key goes to it.
 * The page owns no server state: a section's widget reads its own.
 * A section may show a picture viewer over the whole box (`p-settings__layer`, the last child of the box): the page provides
 * the layer (`SETTINGS_LAYER`: its element and an `open` flag), the section teleports its viewer in and sets `open`; while it is set the
 * section list, the section and the phone's bar are `inert`, so Tab cycles the viewer alone, and a key that reaches the window from
 * outside the viewer puts the focus back on it instead of closing the window.
 */
const router = useRouter();
const route = useRoute();
const nav = useSettingsNav();
const store = useSettingsNavStore();
const phone = useMediaQuery(PHONE_QUERY);
useSettingsSession();
// a window opened by a click lands on its list without a ring; the first key that moves through the controls brings the ring
const ringOff = ref(store.byPointer);
const RING_KEYS = new Set([
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
]);

const sections = visibleSections();
// a device that is not this PC (any host but its own, never the width) reads every section as facts: the head says so once, with a lock
const guest = !isLoopbackHost(window.location.hostname);
// the head's lock: «Лише з ПК» on a section that stays this PC's, the right's reason on one a right opens (none once it is on)
const rights = useRemoteRights();
const lock = computed(() => {
  if (!guest || nav.section.value === 'credits') {
    return null;
  }
  const gate = current.value?.gate;
  const door = gate === undefined ? undefined : rights.door(gate);
  return door === undefined
    ? w().common.pcOnly
    : door.open
      ? null
      : (door.reason ?? w().common.pcOnly);
});
const current = computed(
  () => sections.find((section) => section.id === nav.section.value) ?? null,
);
// the phone's list tints the section the user was last in
const listCurrent = computed(() => (phone.value ? store.lastSection : (current.value?.id ?? null)));

// an unknown or hidden section goes to the first; the desktop has no list screen, so an empty one does too. The path
// is watched as well: the studio page's own redirect (`/` to the first project) can overtake the replace below
// and put the old query back, which no change of the section would notice
watch(
  [() => nav.section.value, phone, () => route.fullPath],
  () => {
    const first = sections[0];
    if (first === undefined) {
      return;
    }
    const wrong = nav.section.value === null ? !phone.value : current.value === null;
    if (wrong) {
      void router.replace({ query: { ...route.query, settings: first.id } });
    }
  },
  { immediate: true },
);
watch(
  current,
  (section) => {
    if (section !== null) {
      store.lastSection = section.id;
    }
  },
  { immediate: true },
);

const list = ref<InstanceType<typeof CSettingsNav> | null>(null);
const sectionBox = ref<HTMLElement | null>(null);
const modal = ref<InstanceType<typeof CModalBox> | null>(null);
/** The box's element, once it stands. */
const box = computed(() => modal.value?.box ?? null);
/** The layer over the box for a section's viewer, and whether one shows in it. */
const layer = ref<HTMLElement | null>(null);
const viewerOpen = ref(false);
provide(SETTINGS_LAYER, { el: layer, open: viewerOpen });

/** The viewer showing in the layer, if it is there (a section sets `open` just before it draws one). */
const viewer = (): HTMLElement | null =>
  viewerOpen.value ? (layer.value?.querySelector<HTMLElement>('[role="dialog"]') ?? null) : null;

/** Focus goes to the current row of the list, or on the phone's section screen to the section itself (not ←: its ring and tooltip would cover the first line). */
async function focusEntry(): Promise<void> {
  await nextTick();
  if (phone.value && nav.section.value !== null) {
    sectionBox.value?.focus();
  } else {
    list.value?.focusCurrent();
  }
}

onMounted(() => {
  void focusEntry();
});
onBeforeUnmount(() => {
  setToastSurface(null);
});
// the toasts stand inside the window (on the phone it is the whole screen, where they keep their own place)
watch(
  [box, phone],
  ([el, small]) => {
    setToastSurface(small ? null : el);
  },
  { immediate: true, flush: 'post' },
);
// on the phone every screen is new: land on its first thing. On the desktop the ring belongs to the open section's row only: when
// the section changes some other way than the list's own arrows and clicks (a link, a toast's button, the address) and the focus
// is still on the row of the section that was left, it moves to the open one
watch(
  () => nav.section.value,
  async () => {
    if (phone.value) {
      void focusEntry();
      return;
    }
    await nextTick();
    const held = document.activeElement;
    if (
      held instanceof HTMLElement &&
      held.dataset.section !== undefined &&
      held.dataset.section !== nav.section.value
    ) {
      list.value?.focusCurrent();
    }
  },
);

/**
 * The page's own answer to a key, asked by the shell before its Tab and Esc rules: while a viewer shows, the key is the viewer's (focus
 * goes back to it, nothing closes); a key that fell outside the window is offered to the open section first (Esc of a LoRA's detail);
 * Ctrl+, closes the window and Ctrl+S is kept from the browser (`settingsModalKey`). True when it took the key.
 */
function takeKey(event: KeyboardEvent, inside: boolean): boolean {
  if (RING_KEYS.has(event.key)) {
    ringOff.value = false;
  }
  const shown = viewer();
  if (shown !== null && !shown.contains(event.target as Node | null)) {
    event.preventDefault();
    shown.focus({ preventScroll: true });
    return true;
  }
  if (!inside && offerSectionKey(event)) {
    return true;
  }
  const action = settingsModalKey(event);
  if (action === 'block' || (action === 'close' && !isEscape(event))) {
    event.preventDefault();
    if (action === 'close') {
      noteSettingsKey(event, 'toggle');
      nav.close();
    }
    if (!inside) {
      modal.value?.focus();
    }
    return true;
  }
  return false;
}

/** The action history's keys pass the window, unless a viewer shows: then every key is the viewer's (`takeKey`). */
function passesUnlessViewer(event: KeyboardEvent): boolean {
  return viewer() === null && passesToHistory(event);
}

// a press inside the window brings the ring back to the pointer's rules
function onBoxDown(): void {
  ringOff.value = true;
}
</script>

<template>
  <c-modal-box
    ref="modal"
    :label="w().web.pages.pSettings.title"
    :size="phone ? 'full' : 'wide'"
    :pass-keys="passesUnlessViewer"
    :take-key="takeKey"
    :return-to="store.opener"
    backdrop-testid="settings-backdrop"
    data-settings-modal
    data-testid="settings-modal"
    @close="nav.close()"
    @pointerdown="onBoxDown"
  >
    <div
      class="p-settings"
      :class="{ 'p-settings_phone': phone }"
      :data-ring-off="ringOff ? '' : undefined"
      data-testid="settings-page"
    >
      <header v-if="phone" class="p-settings__bar" :inert="viewerOpen ? true : undefined">
        <c-icon-button
          icon="back"
          :label="w().web.shared.ui.back"
          data-testid="settings-back"
          @click="nav.back()"
        />
        <h1 class="p-settings__bar-title">{{ current?.label ?? w().web.pages.pSettings.title }}</h1>
        <c-pc-only v-if="lock !== null" :text="lock" />
      </header>
      <div class="p-settings__main" :inert="viewerOpen ? true : undefined">
        <c-settings-nav
          v-if="!phone || nav.section.value === null"
          ref="list"
          class="p-settings__nav"
          :sections="sections"
          :current="listCurrent"
          :titled="!phone"
          :move-opens="!phone"
          :pin-foot="!phone"
          @select="nav.choose"
        />
        <section
          v-if="current !== null && (!phone || nav.section.value !== null)"
          ref="sectionBox"
          class="p-settings__section"
          tabindex="-1"
          :aria-label="current.label"
          data-testid="settings-section"
        >
          <header v-if="!phone" class="p-settings__head">
            <h2 class="p-settings__title">{{ current.label }}</h2>
            <c-pc-only v-if="lock !== null" :text="lock" class="p-settings__lock" />
            <c-icon-button
              icon="close"
              :label="w().web.shared.ui.close"
              :kbd="shortcutKeys('control.back')"
              @click="nav.close()"
            />
          </header>
          <div class="p-settings__body">
            <component :is="current.widget" />
          </div>
        </section>
      </div>
      <!-- the viewer of a section stands here, over the whole box; the layer takes no press itself, the viewer in it does -->
      <div ref="layer" class="p-settings__layer" data-testid="settings-layer" />
    </div>
  </c-modal-box>
</template>

<style lang="sass" scoped>
// the content fills the shell's box: the list on the left, the section on the right
.p-settings
  display: grid
  grid-template-rows: minmax(0, 1fr)
  grid-template-columns: size(panel-left) minmax(0, 1fr)
  width: 100%
  height: 100%

// over the whole box and under its rounded corners (the box clips); click-through, a viewer inside it takes pointers itself
.p-settings__layer
  position: absolute
  inset: 0
  z-index: z(raised)
  pointer-events: none

.p-settings__bar
  grid-column: 1 / -1
  height: size(topbar)
  +bar

.p-settings__bar-title
  flex: 1
  min-width: 0
  +text(title)
  +truncate

// the list and the section sit in the box's row; on desktop the main is transparent to the grid
.p-settings__main
  display: contents

// the list's head is level with the section's: both are the side panels' one head; the PC's list scrolls inside the nav above its fixed foot, the phone's list is the screen's own scroller
.p-settings__nav
  grid-column: 1
  grid-row: 1
  min-height: 0
  +hairline(right)

// a programmatic landing place on the phone, not a control: no ring
.p-settings__section
  display: grid
  grid-column: 2
  grid-row: 1
  grid-template-rows: auto minmax(0, 1fr)
  min-width: 0
  min-height: 0
  outline: none
  &:focus-visible
    outline: none

// the title stands on the cells' label edge and the × on their trailing column, both the body's 16 px + a cell's 16 px in
.p-settings__head
  +panel-head
  padding-right: space(8)
  padding-left: space(8)

.p-settings__title
  +panel-title

// the lock stands by the title (the free room goes after it, not around it)
.p-settings__lock
  margin-right: auto
  margin-left: space(1)

// the section scrolls under its head; its cells respond to this width, not to the window. The content edge stays 16 px from
// the right whether or not the section scrolls, so the trailing column never moves when a bar appears
.p-settings__body
  min-height: 0
  padding: 0 0 space(4) space(4)
  overflow-y: auto
  container: panel / inline-size
  +custom-scroll
  +scroll-gutter(space(4))

// the phone: the whole screen, the bar, then the list or the section
.p-settings_phone
  grid-template-rows: auto minmax(0, 1fr)
  grid-template-columns: minmax(0, 1fr)

.p-settings_phone .p-settings__main
  display: grid
  grid-column: 1
  grid-row: 2
  grid-template-columns: minmax(0, 1fr)
  grid-template-rows: minmax(0, 1fr)
  min-height: 0

.p-settings_phone .p-settings__nav,
.p-settings_phone .p-settings__section
  grid-column: 1
  grid-row: 1

.p-settings_phone .p-settings__nav
  padding-bottom: space(4)
  overflow-y: auto
  box-shadow: none
  +custom-scroll

.p-settings_phone .p-settings__body
  padding-top: space(4)
</style>
