<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { PRODUCT_NAME } from '@onart/contracts';
import { computed, nextTick, ref } from 'vue';

import { useAgentPulse } from '../../entities/agent/index.ts';
import { needsAttention, useEnvironment } from '../../entities/environment/index.ts';
import { useNewerVersion, useUpdateDot } from '../../entities/update/index.ts';
import { useMemoryWindowStore } from '../../entities/memory/index.ts';
import { useBackendLost } from '../../shared/api/index.ts';
import { useSettingsNav } from '../../features/settings-nav/index.ts';
import {
  isLoopbackHost,
  PHONE_QUERY,
  shortcutKeys,
  TOUCH_QUERY,
  useMediaQuery,
  windowShellBridge,
} from '../../shared/lib/index.ts';
import { CDivider, CIconButton, COnartMark, floatingLayerOpen } from '../../shared/ui/index.ts';
import CDiskStatus from './c-disk-status/index.vue';
import CDownloadsStatus from './c-downloads-status/index.vue';
import CHistoryStatus from './c-history-status/index.vue';
import CMemoryStatus from './c-memory-status/index.vue';
import CMoreSheet from './c-more-sheet/index.vue';
import CNotificationsStatus from './c-notifications-status/index.vue';
import CPhoneQr from './c-phone-qr/index.vue';
import CQueueStatus from './c-queue-status/index.vue';
import CShortcutsSheet from './c-shortcuts-sheet/index.vue';
import CUpdateStatus from './c-update-status/index.vue';
import { moreEntries } from './more-entries.ts';
import CWindowControls from './c-window-controls/index.vue';

import type { SheetAction } from './more-entries.ts';

const SETTINGS_KEYS = shortcutKeys('window.settings');

/**
 * The top bar of the studio frame (the mockup's header): the product's wordmark (`c-onart-mark`; its accessible name «Onart» is hidden text) at x 16 (no «Анонімно» pill: the session's head is the gallery line's), then the
 * memory pill (`c-memory-status`: two icons, RAM and VRAM, each with its GB, white while that memory holds a model, a heartbeat while one loads,
 * grey while none; the dropdown has the load, «З памʼяті»; the icons alone on the phone), the disk pill after it (`c-disk-status`: the disk icon and the bytes Onart's files take, an orange dot while
 * the drive is short; its window lists what can be freed and the downloads' need and opens «Дисковий простір»; not drawn on the phone, whose menu sheet has its rows), a vertical separator of the bar's full height, then the group: the
 * queue pill (`c-queue-status`: the queue's icon and the count of queued frames, dimmed with no number and as wide as the icon when empty; a click opens the queue popover)
 * and the downloads icon right of it (`c-downloads-status`: the studio's one download chain across the three catalogs, with the overall percent beside the icon while files download;
 * the action history third, `c-history-status`: the `history` icon alone, a list of the user's acts to roll back and bring back; the notifications fourth, `c-notifications-status`: the `notifications` bell alone, every toast that appeared, removable), the keyboard icon
 * that opens the shortcuts sheet (`c-shortcuts-sheet`), the phone's QR (`c-phone-qr`), the gear that opens
 * the settings modal (pressed while the modal is open, absent when the app has no settings section; a 6 px
 * near-white dot while the engine is not installed, failed or needs a sync, or a newer version of the app stands) and, in the Electron shell
 * only, the window's own buttons after the gear (`c-window-controls`). While a newer version of the app stands a white glowing «Оновити» (`c-update-status`, its icon and the word) sits between the gear
 * and the window's buttons as its own block behind a full-height rule (on the phone, the icon alone in a square before the menu button, on the bar's own gap); it opens «Застосунок» at the «Оновлення» row. A modal opens under the bar
 * (`+modal-layer`), so the bar keeps its look and stays live while it is open. The bar holds no panel toggle: the right panel never
 * collapses, and the left panel's icon is in its own head, hidden or not (the phone's too: its head is the gallery line's start); on a phone the right panel is a tab.
 * The bar never carries the project's name: the gallery's head owns it.

 * In the shell the window has no system frame, so the bar is its drag region (`c-top-bar_app`, `app-region: drag`,
 * wherever `windowShellBridge()` answers, whatever the layout) and every control in it is `no-drag`. The PC's bar never folds an icon
 * into a menu: from 768 px up every icon stands in it (the QR only on the PC itself), and the shell's least width is computed from the full bar.
 * The phone (up to 767 px) is one row: the full wordmark at the left, then at the right the queue pill, the history, the notifications (never hidden, 32 px squares on the bar's own 8 px gap), the update icon while a newer version stands and the menu button (`menu`, «Меню»: `c-more-sheet`, a bottom sheet of the memory widget, the downloads, «Налаштування» and the keys / QR entries; its dot says something inside needs an act), whose glyph ends on the line the gallery's tiles end on. The memory pill, the downloads icon and the gear are not drawn there; their components stay mounted (the pill's window, poll and key, the downloads' popover and key) and open from the sheet's rows.
 */
const props = defineProps<{
  /** Whether the project drawer is open on the phone: a press on any bar control closes it first. */
  leftOpen: boolean;
}>();
const emit = defineEmits<{
  /** A bar control was pressed while the phone's drawer was open: the page closes the drawer. */
  'toggle-left': [];
}>();

/** A press on any bar control, drawer open on the phone: the drawer closes under the sheet that opens. */
function closeDrawerFirst(event: MouseEvent): void {
  if (
    phone.value &&
    props.leftOpen &&
    event.target instanceof Element &&
    event.target.closest('button') !== null
  ) {
    emit('toggle-left');
  }
}

const phone = useMediaQuery(PHONE_QUERY);
// the event stream dropped: the bar's icons dim (the queue's icon turns to the offline glyph), where the page below still looks live
const lost = useBackendLost();
// the QR is for the PC (the device decides, not the window's width: a narrow PC window keeps it); the keys for anything with a keyboard, so not the phone
const onPc = isLoopbackHost(window.location.hostname);
// a finger has no keyboard and is no PC to open the studio on, whatever address the page was opened by
const touch = useMediaQuery(TOUCH_QUERY);
// the phone's sheet lists the keys and the QR where the device has them (the bar has no room for their icons there)
const sheetItems = computed(() => moreEntries({ pc: onPc && !touch.value }));
const sheet = ref<InstanceType<typeof CMoreSheet> | null>(null);
const moreAnchor = computed(() => sheet.value?.anchor ?? null);
const keysOpen = ref(false);
const qrOpen = ref(false);
const downloadsOpen = ref(false);
const diskOpen = ref(false);
const settings = useSettingsNav();
const memoryWindow = useMemoryWindowStore();

/** A row of the phone's sheet: it closes itself right after it emits, so what it opens opens one tick later. */
async function pickMore(action: SheetAction): Promise<void> {
  await nextTick();
  if (action === 'keys') {
    keysOpen.value = true;
  } else if (action === 'qr') {
    qrOpen.value = true;
  } else if (action === 'downloads') {
    downloadsOpen.value = true;
  } else if (action === 'memory') {
    memoryWindow.show();
  } else if (action === 'disk') {
    diskOpen.value = true;
  } else {
    settings.toggle('gear');
  }
}
// decided once: the shell's bridge is there for the page's whole life or not at all
const inApp = windowShellBridge() !== undefined;
// the gear's dot (the PC only: another device can do nothing about it): the engine is not installed, its install failed, or its packages are behind
const environment = useEnvironment();
// the mark's `>_` lights when an agent gives a command
const agentPulse = useAgentPulse();
// a newer version of the app stands: the same quiet dot (its row is in «Застосунок»)
const updateDot = useUpdateDot();
// the PC's «Оновити» stands as its own block behind a rule: the rule is drawn exactly while the button is
const newerVersion = useNewerVersion();
const updateBlock = computed(() => !phone.value && newerVersion.value !== null);
const gearDot = computed(
  () =>
    onPc &&
    ((environment.data.value !== undefined && needsAttention(environment.data.value)) ||
      updateDot.value),
);
</script>

<template>
  <header
    class="c-top-bar"
    :class="{
      'c-top-bar_app': inApp,
      'c-top-bar_phone': phone,
      'c-top-bar_drag': inApp && !floatingLayerOpen,
      'c-top-bar_lost': lost,
    }"
    @click.capture="closeDrawerFirst"
  >
    <!-- the wordmark is the title; the name «Onart» is its text, visually hidden -->
    <h1 class="c-top-bar__title">
      <c-onart-mark class="c-top-bar__word" :agent-pulse="agentPulse.seq" />
      <span class="c-top-bar__name">{{ PRODUCT_NAME }}</span>
    </h1>
    <!-- the memory pill (RAM and VRAM as icons with their GB) opens the right part of the bar -->
    <c-memory-status class="c-top-bar__memory" />
    <!-- the disk pill (Onart's bytes) stands right after the memory, before the separator; its window lists what can be freed and the downloads' need -->
    <c-disk-status v-model:open="diskOpen" class="c-top-bar__disk" />
    <!-- the separator of the bar's full height between the memory and the group on its right; the phone's bar has no memory to part -->
    <c-divider v-if="!phone" variant="vertical" class="c-top-bar__split" />
    <!-- the group: the queue, then the downloads (the studio's one download chain), the action history third, the notifications fourth -->
    <c-queue-status class="c-top-bar__status" />
    <c-downloads-status v-model:open="downloadsOpen" class="c-top-bar__downloads" />
    <c-history-status class="c-top-bar__history" />
    <c-notifications-status class="c-top-bar__notifications" />
    <c-divider v-if="!phone" variant="vertical" class="c-top-bar__rule" />
    <!-- the keys are for a keyboard: the sheet is not drawn on a phone itself; on the phone layout of a PC tab its icon is hidden and the sheet's row opens it -->
    <c-shortcuts-sheet
      v-if="!phone || onPc"
      v-model:open="keysOpen"
      class="c-top-bar__keys"
      :anchor-el="phone ? moreAnchor : undefined"
    />
    <!-- the phone's address and QR: left of the gear, drawn only on the PC; on the phone layout its icon is hidden and the sheet's row opens it -->
    <c-phone-qr
      v-model:open="qrOpen"
      class="c-top-bar__qr"
      :anchor-el="phone ? moreAnchor : undefined"
    />
    <c-icon-button
      v-if="!phone && settings.available.value"
      class="c-top-bar__gear"
      data-settings-gear
      icon="settings"
      :label="w().web.pages.pSettings.title"
      :kbd="SETTINGS_KEYS"
      :pressed="settings.isOpen.value"
      :badge="gearDot"
      @click="settings.toggle('gear')"
    />
    <!-- a newer version stands: on the PC «Оновити» is its own block, behind a full-height rule after the gear; on the phone it is before the menu button; the button is drawn by its own state -->
    <c-divider
      v-if="updateBlock && settings.available.value"
      variant="vertical"
      class="c-top-bar__rule"
    />
    <c-update-status v-if="settings.available.value" class="c-top-bar__update" />
    <!-- the phone's menu button: the memory, the downloads, the settings and the entries above, as a sheet of widgets -->
    <c-more-sheet
      v-if="phone"
      ref="sheet"
      class="c-top-bar__more"
      :entries="sheetItems"
      :settings="settings.available.value"
      :settings-dot="gearDot"
      @pick="pickMore"
    />
    <!-- the frameless window's buttons, last: drawn wherever the shell's bridge answers, whatever the layout -->
    <c-window-controls v-if="inApp" class="c-top-bar__window" />
  </header>
</template>

<style lang="sass" scoped>
.c-top-bar
  min-width: 0
  height: size(topbar)
  // the drop order below is by the bar's own width (container queries), not by the window's
  container: bar / inline-size
  +bar

// the shell's window has no system frame: the bar drags it, every control below opts out; while a menu or popover is open
// the bar is no drag region (`floatingLayerOpen`): Electron gives the page no press on one, so a press on the empty bar
// could not close the layer
.c-top-bar_drag
  app-region: drag
  -webkit-app-region: drag

// a lost stream: every icon of the bar at the disabled tone, nothing moves
.c-top-bar_lost :deep(.c-icon)
  +tone(3, icon)

.c-top-bar__status,
.c-top-bar__memory,
.c-top-bar__disk,
.c-top-bar__downloads,
.c-top-bar__history,
.c-top-bar__notifications,
.c-top-bar__keys,
.c-top-bar__qr,
.c-top-bar__more,
.c-top-bar__gear,
.c-top-bar__update,
.c-top-bar__window
  app-region: no-drag
  -webkit-app-region: no-drag

.c-top-bar__title
  flex: none
  display: flex
  align-items: center
  +text(title)

.c-top-bar__name
  +sr-only

// the queue pill is an icon and a number: it never shrinks; on the phone it opens the group at the right, so the free room is left of it
// and a count growing eats that room and moves nothing else
.c-top-bar__status
  flex: none
  +phone
    margin-left: auto

// the downloads icon never shrinks; the phone's «⋯» sheet has its row (the popover stays mounted for it)
.c-top-bar__downloads
  flex: none
  +phone(display, none)

// the history and notifications icons never shrink and never go (the last of the group)
.c-top-bar__history,
.c-top-bar__notifications
  flex: none

// on the phone the group's icons are 32 px squares on the bar's own 8 px gap (the update button's square too); the menu button, last,
// hangs out by its glyph's inset so the glyph ends on the line the tiles end on
.c-top-bar__more
  +phone
    +edge(right, size(icon-btn))

// the memory pill leads the right part of the bar and takes the free space's side; it cuts its figures when the bar narrows (the two icons stay and never shrink under the gear).
// The phone's bar has none: the «⋯» sheet's widget is its reading (the pill stays mounted for its window, its poll and its key)
.c-top-bar__memory
  flex: none
  margin-left: auto
  +phone(display, none)

// the disk pill follows the memory pill; the phone's sheet has its rows (the pill stays mounted for the window they open)
.c-top-bar__disk
  flex: none
  +phone(display, none)

// the phone layout lists the keys and the QR in the sheet; their components stay mounted for it
.c-top-bar__keys
  flex: none
  +phone(display, none)

.c-top-bar__qr
  flex: none
  +phone(display, none)

// the rule between the notifications and the keys / QR, and the one between the gear and «Оновити»; the phone draws none (`v-if`).
// The split between the memory and the queue-downloads group is the same: no margin of its own, the bar's gap (8) is its only air
.c-top-bar__rule,
.c-top-bar__split
  flex: none
  align-self: stretch
  height: auto

// the update button is as wide as its icon and word and never shrinks
.c-top-bar__update
  flex: none

.c-top-bar__window
  flex: none

// a narrow bar of the PC (the phone layout has its own 48 px pitch and takes none of this): every width up to the one where the usual 8 px
// gaps fit the full bar (window buttons in). The bar is tight on every unit, so the gaps shrink from 8 to 4 px (a
// negative margin on each part: the bar, being the container, cannot restyle its own `gap`) and the window buttons' gaps shrink;
// the gear and the window buttons stay. The number is `TIGHT_BELOW` of the shell's `least-width.ts`, which also gives the window
// its least width; a test there fails when it or the bar's parts drift apart
@container bar (max-width: 802px)
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__title)
    margin-right: -(space(1))

  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__status)
    margin-right: -(space(1))

  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__memory),
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__disk)
    margin-right: -(space(1))

  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__downloads),
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__history),
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__notifications),
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__keys),
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__qr)
    margin-right: -(space(1))

  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__split),
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__rule)
    margin-right: -(space(1))

  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__gear),
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__update)
    margin-right: -(space(1))

  // the gear (or the update button after it) ends the bar when no window buttons follow: its box stops at the padding
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__gear:last-child),
  .c-top-bar:not(.c-top-bar_phone) :deep(.c-top-bar__update:last-child)
    margin-right: 0

  .c-top-bar:not(.c-top-bar_phone) :deep(.c-window-controls)
    gap: space(.5)
</style>
