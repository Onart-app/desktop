<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { statusNote, useEnvironment } from '../../../entities/environment/index.ts';
import {
  MEMORY_POLL_MS,
  memoryLights,
  pillWord,
  useMemoryWindowStore,
} from '../../../entities/memory/index.ts';
import { usePanelMemory } from '../../../features/compose/index.ts';
import { useMemoryMessages } from '../../../features/memory-actions/index.ts';
import { useCloseOnSettings, useSettingsNav } from '../../../features/settings-nav/index.ts';
import { PHONE_QUERY, shortcutKeys, useMediaQuery } from '../../../shared/lib/index.ts';
import { CDivider, CTooltip } from '../../../shared/ui/index.ts';
import CBarDot from '../c-bar-dot/index.vue';
import CMemoryFigure from './c-memory-figure/index.vue';
import CMemoryPopover from './c-memory-popover/index.vue';
import { memoryKey } from './memory-keys.ts';
import { memoryFiguresOf, memoryPairText } from './memory-labels.ts';

/**
 * `<c-memory-status />` — the top bar's memory pill (the window on `memory.status`; icons and numbers
 * only): what is in memory, and nothing about the queue. ONE rounded 32 px box as wide as its content, the trigger of
 * the memory window (`c-memory-popover`): two figures, RAM (`memory-stick`) and VRAM (`gpu`), each its icon with the GB in use beside it
 * (`c-memory-figure`; no label, no total), a hairline between them. An icon is white while that memory holds a model of ours, pulses (a
 * heartbeat; a steady white under reduced motion) while one loads, grey and dimmed while it holds none (`memoryLights`); a failed load
 * is the red dot at the pill's corner (`c-bar-dot`), the icons keep their tones. The pill carries no button and no word: the install's words (`pillWord`: «Рушій не встановлено», «Встановлення 4 з 10»), a
 * failure, a lack of room and the chosen model's name are the tooltip's second line. [G] toggles the window, [Alt]+[G] opens it from a field
 * (`memory-keys.ts`). The status is polled every 3 s while the page is visible; on the phone only while the sheet is open. Phone: the same
 * button with the two icons alone (the hollow dot of «a job waits» at the corner) that opens the same window as a sheet. Before the first reading the pill is drawn at once, waiting
 * (dashes for the figures, `aria-disabled`, no window), so the bar never shifts when the reading comes; while the studio does not answer it stays so and the queue pill says why. The studio opened with `?memory=1` (the tray's «Відкрити памʼять») opens the
 * window and drops the key from the address. The pill also keeps the memory's messages (`useMemoryMessages`): the offer toasts close when
 * their parts are on their way in, and «VRAM тримає асистент» rises while frames wait for room the helper holds.
 */
/** How long after an act the pill reads the memory a second time (the lane has taken the act by then), in ms. */
const REREAD_MS = 600;

/** The query key of the tray's «Відкрити памʼять». */
const MEMORY_PARAM = 'memory';

/** Whether the page was loaded with {@link MEMORY_PARAM} in its search part; the key is dropped from the address (`replaceState`, the history's own state kept). */
function openedByTray(): boolean {
  const { pathname, search, hash } = window.location;
  const params = new URLSearchParams(search);
  if (!params.has(MEMORY_PARAM)) {
    return false;
  }
  params.delete(MEMORY_PARAM);
  const rest = params.toString();
  try {
    window.history.replaceState(
      window.history.state,
      '',
      `${pathname}${rest === '' ? '' : `?${rest}`}${hash}`,
    );
  } catch {
    // the address keeps the key: harmless, the window only opens once per load
  }
  return true;
}

const phone = useMediaQuery(PHONE_QUERY);
const memoryWindow = useMemoryWindowStore();
const memory = usePanelMemory(
  computed(() => (phone.value && !memoryWindow.open ? false : MEMORY_POLL_MS)),
);

useMemoryMessages(computed(() => memory.data.value));

// the settings window is the one layer over the page: opening it closes the memory window, and while it stands nothing opens the
// memory window (the offer toast's «Памʼять»)
const settingsNav = useSettingsNav();
watch(
  settingsNav.isOpen,
  (opened) => {
    memoryWindow.blocked = opened;
  },
  { immediate: true },
);
useCloseOnSettings(memoryWindow.hide);

// a load, an unload or a cancel the studio answered: read the memory now, so the pill follows the click (the toast's «У памʼять»)
// at once instead of at the next poll, and once more shortly after, when the lane has taken the act
let reread: ReturnType<typeof setTimeout> | null = null;
watch(
  () => memoryWindow.acted,
  () => {
    void memory.refetch();
    if (reread !== null) {
      clearTimeout(reread);
    }
    reread = setTimeout(() => {
      reread = null;
      void memory.refetch();
    }, REREAD_MS);
  },
);

// the tray's «Відкрити памʼять» loads the studio at `?memory=1`. The router keeps its address in the hash, so the key sits in
// `location.search` (like `intro=played`): it is read once here, the window opens (once the pill is drawn) and the key leaves
// the address, so a reload does not open the window again
if (openedByTray()) {
  memoryWindow.show();
}

const trigger = ref<HTMLElement | null>(null);

const environment = useEnvironment();
const install = computed(() => {
  const status = environment.data.value;
  const text = status === undefined ? null : statusNote(status);
  return status === undefined || text === null
    ? null
    : { text, busy: status.state === 'installing' };
});
const word = computed(() => pillWord(memory.data.value, install.value));
// the pill is drawn at once, so the bar never shifts when the first reading comes; until then it waits: dashes for the figures, no window
const ready = computed(() => memory.data.value !== undefined && word.value !== null);
const busy = computed(() => word.value?.tone === 'busy');
const trouble = computed(() => word.value?.tone === 'danger');
/** Whether RAM and VRAM each hold a model, take one in, or hold none (the icons' tones). */
const lights = computed(() => memoryLights(memory.data.value));
/** One memory's line in the tooltip, «RAM: 20,3 / 64GB»; none when the studio cannot read that memory. */
function tipLine(
  label: string,
  one: { totalMb: number; freeMb: number } | null | undefined,
): string[] {
  if (one === null || one === undefined) {
    return [];
  }
  const figures = memoryFiguresOf(one);
  return [`${label}: ${memoryPairText(figures)}`];
}
/** The tooltip: «Памʼять», the two memories in full (the pill shows the GB in use only) and the pill's word (the chosen model, a failure, the install). */
const tip = computed(() =>
  [
    w().web.entities.memory.offer.window,
    ...tipLine('RAM', memory.data.value?.ram),
    ...tipLine('VRAM', memory.data.value?.gpu),
    ...(word.value ? [word.value.text] : []),
  ].join('\n'),
);
/** The reading is an old one (the GPU or the engine did not answer): the numbers dim. */
const stale = computed(() => memory.data.value?.fresh === false);
/** The warning dot: a job waits for a part that is not held. */
const waiting = computed(
  () =>
    memory.data.value?.parts.some((part) => part.neededBy > 0 && part.state !== 'loaded') ?? false,
);

/** [G] opens and closes the window, [Alt]+[G] opens it from a field too. */
function onKeydown(event: KeyboardEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  const key = memoryKey(event, target);
  if (key === null || !ready.value) {
    return;
  }
  event.preventDefault();
  if (key === 'open') {
    memoryWindow.show();
  } else {
    memoryWindow.toggle();
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  if (reread !== null) {
    clearTimeout(reread);
  }
});
</script>

<template>
  <div class="c-memory-status" data-testid="memory">
    <button
      ref="trigger"
      class="c-memory-status__trigger"
      type="button"
      :aria-label="w().web.entities.memory.offer.window"
      aria-haspopup="dialog"
      :aria-expanded="memoryWindow.open"
      :aria-busy="busy || !ready || undefined"
      :aria-disabled="!ready || undefined"
      data-testid="memory-trigger"
      @click="ready && memoryWindow.toggle()"
    >
      <c-memory-figure
        class="c-memory-status__ram"
        icon="memory-stick"
        name="ram"
        :light="lights.ram"
        :pressed="memoryWindow.open"
        :stale="stale"
        :memory="memory.data.value?.ram"
        data-testid="ram"
      />
      <c-divider variant="vertical" class="c-memory-status__rule" />
      <c-memory-figure
        class="c-memory-status__vram"
        icon="gpu"
        name="vram"
        :light="lights.vram"
        :mark="waiting"
        :pressed="memoryWindow.open"
        :stale="stale"
        :memory="memory.data.value?.gpu"
        data-testid="vram"
      />
      <c-bar-dot :dot="trouble ? 'failed' : null" />
      <c-tooltip :target="trigger" :text="tip" :kbd="shortcutKeys('memory.toggle')" />
    </button>
    <c-memory-popover
      v-if="ready && memoryWindow.open && trigger !== null"
      v-model:open="memoryWindow.open"
      :anchor="trigger"
    />
  </div>
</template>

<style lang="sass" scoped>
// the pill: one box as wide as its content; hover tints it, and it stays lit while the window is open
.c-memory-status
  display: flex
  align-items: center
  min-width: 0
  font-variant-numeric: tabular-nums
  +top-bar-pill

.c-memory-status__trigger
  position: relative
  flex: 0 1 auto
  min-width: 0
  overflow: hidden
  +top-bar-pill(trigger)

// the hairline between the two memories is centred on the pill and as high as the icons beside it
.c-memory-status__rule
  align-self: center
  height: size(icon)

// the phone's pill is the two icons (the GB give way, `c-memory-figure__value`)
.c-memory-status__ram,
.c-memory-status__vram
  +phone
    :deep(.c-memory-figure__value)
      display: none
</style>
