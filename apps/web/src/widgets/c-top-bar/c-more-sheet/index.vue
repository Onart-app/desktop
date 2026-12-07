<script setup lang="ts">
import { PRODUCT_NAME } from '@onart/contracts';
import { f, w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { totalsOf } from '../../../entities/downloads/index.ts';
import { freeableOf, headOf, useStorageUsage } from '../../../entities/storage/index.ts';
import { formatPercent } from '../../../shared/lib/index.ts';
import { MEMORY_POLL_MS } from '../../../entities/memory/index.ts';
import { usePanelMemory } from '../../../features/compose/index.ts';
import {
  CDivider,
  CIcon,
  CIconButton,
  CNavRow,
  CPopover,
  CProgress,
  useMoreButton,
} from '../../../shared/ui/index.ts';
import CBarDot from '../c-bar-dot/index.vue';
import { memoryFiguresOf, memoryPairText, usedPercent } from '../c-memory-status/memory-labels.ts';
import { useDownloadsState } from '../use-downloads-state.ts';

import type { BarDot } from '../bar-dot.ts';
import type { MoreEntry, SheetAction } from '../more-entries.ts';

/**
 * `<c-more-sheet :entries :settings :settings-dot @pick />` — the phone bar's menu button (`menu`, «Меню») at its right end and the bottom sheet it opens: the
 * widgets and acts the phone's bar has no room for, as a mobile app lists them. First the memory as a small widget (RAM and VRAM, each its icon,
 * a thin bar and its GB in use of the total; a press says `memory` and the memory sheet opens), then the downloads (`download`, the percent of the
 * model that runs while any), «Налаштування» (`settings`, drawn only where `settings` is true) and the keys and QR entries (`entries`: the keys and the
 * phone's QR, each where its device has it). A row says `pick` and the sheet closes; the parent opens what the row stands for one tick later, so
 * a sheet never opens over this one. The button carries a `c-bar-dot` (`BarDot`) while something inside needs an act: a failed download left to
 * retry (red), or the engine's install needing a look (`settingsDot`, white). The memory is read every 3 s only while the sheet is open.
 * It exposes the button (`anchor`), where the focus returns.
 */
const props = defineProps<{
  /** The keys and QR entries for this device: drawn after the settings row. */
  entries: readonly MoreEntry[];
  /** The settings window exists in this build: its row is drawn. */
  settings: boolean;
  /** The engine needs a look (not installed, failed, behind): the button and the row carry the dot. */
  settingsDot: boolean;
}>();
const emit = defineEmits<{
  /** A row was pressed: the sheet is closing. */
  pick: [action: SheetAction];
}>();

const { open, button, anchor } = useMoreButton();
defineExpose({ anchor });

const memory = usePanelMemory(computed(() => (open.value ? MEMORY_POLL_MS : false)));
const downloads = useDownloadsState();
const usage = useStorageUsage();
const disk = computed(() => headOf(usage.data.value));
const freeable = computed(() => freeableOf(usage.data.value?.items ?? []));
/** The disk row of the sheet: Onart's bytes against the head drive's total, as the memory rows are (a dash with no figure). */
const diskGauge = computed(() => {
  const total = disk.value.drive?.totalBytes ?? null;
  return {
    value: total === null || total === 0 ? 0 : disk.value.onart / total,
    text:
      usage.data.value === undefined || disk.value.counting || disk.value.notCounted
        ? '—'
        : total === null
          ? f().gb(disk.value.onart)
          : w().web.widgets.cTopBar.disk.ofTotal(f().gb(disk.value.onart), f().gb(total)),
  };
});
/** The downloads row's count: how many files and what they still need («2 · ще 14,1GB»), the running percent when the sizes are not known. */
const downloadsCount = computed(() => {
  if (!downloads.active.value) {
    return undefined;
  }
  const remaining = totalsOf(downloads.files.value, 0).remaining;
  return remaining > 0
    ? w().web.widgets.cTopBar.disk.downloadsCount(downloads.files.value.length, f().gb(remaining))
    : formatPercent(downloads.percent.value);
});

/** The two memories of the widget: icon, name, how full the bar is and the figures («41,2 / 64GB», dashes with no reading). */
const gauges = computed(() =>
  (
    [
      { name: 'RAM', icon: 'memory-stick', memory: memory.data.value?.ram },
      { name: 'VRAM', icon: 'gpu', memory: memory.data.value?.gpu },
    ] as const
  ).map(({ name, icon, memory: one }) => {
    const figures = one === null || one === undefined ? null : memoryFiguresOf(one);
    return {
      name,
      icon,
      value: (usedPercent(one) ?? 0) / 100,
      text: figures === null ? '—' : memoryPairText(figures),
    };
  }),
);

/** The dot of the button: a failure first (also while other files download: the icon's own dot then says the bytes move), then the engine's install. */
const dot = computed<BarDot>(() => {
  if (downloads.failed.value) {
    return 'failed';
  }
  return props.settingsDot ? 'news' : null;
});

function pick(action: SheetAction): void {
  open.value = false;
  emit('pick', action);
}
</script>

<template>
  <span class="c-more-sheet">
    <c-icon-button
      ref="button"
      icon="menu"
      :label="w().web.widgets.cTopBar.moreEntries.menu"
      :pressed="open"
      aria-haspopup="dialog"
      :aria-expanded="open"
      data-testid="top-bar-more"
      @click="open = !open"
    >
      <c-bar-dot :dot="dot" />
    </c-icon-button>
    <c-popover
      v-model:open="open"
      :anchor="anchor"
      :label="w().web.widgets.cTopBar.moreEntries.menu"
    >
      <div class="c-more-sheet__body" data-testid="more-sheet">
        <div class="c-more-sheet__gauges">
          <button
            class="c-more-sheet__memory"
            type="button"
            :aria-label="w().web.entities.memory.offer.window"
            aria-haspopup="dialog"
            data-testid="more-memory"
            @click="pick('memory')"
          >
            <span v-for="gauge in gauges" :key="gauge.name" class="c-more-sheet__gauge">
              <c-icon class="c-more-sheet__icon" :name="gauge.icon" />
              <span class="c-more-sheet__name">{{ gauge.name }}</span>
              <c-progress class="c-more-sheet__bar" :value="gauge.value" :label="gauge.name" />
              <span class="c-more-sheet__figure">{{ gauge.text }}</span>
            </span>
          </button>
          <button
            class="c-more-sheet__memory"
            type="button"
            :aria-label="w().web.entities.storage.title"
            aria-haspopup="dialog"
            :disabled="disk.notCounted"
            data-testid="more-disk"
            @click="pick('disk')"
          >
            <span class="c-more-sheet__gauge">
              <c-icon class="c-more-sheet__icon" name="on-disk" />
              <span class="c-more-sheet__name">{{ PRODUCT_NAME }}</span>
              <c-progress
                class="c-more-sheet__bar"
                :value="diskGauge.value"
                :label="w().web.entities.storage.title"
              />
              <span class="c-more-sheet__figure">{{ diskGauge.text }}</span>
            </span>
          </button>
        </div>
        <c-nav-row
          v-if="freeable.total > 0"
          icon="trash"
          :label="w().web.entities.storage.freeable"
          :count="f().gb(freeable.total)"
          data-testid="more-freeable"
          @click="pick('disk')"
        />
        <c-divider />
        <c-nav-row
          icon="install"
          :label="w().web.entities.workspace.look.icons.download"
          :count="downloadsCount"
          data-testid="more-downloads"
          @click="pick('downloads')"
        />
        <c-nav-row
          v-if="settings"
          icon="settings"
          :label="w().web.pages.pSettings.title"
          data-testid="more-settings"
          @click="pick('settings')"
        />
        <template v-if="entries.length > 0">
          <c-divider />
          <c-nav-row
            v-for="entry in entries"
            :key="entry.value"
            :icon="entry.icon"
            :label="entry.label"
            :data-testid="`more-${entry.value}`"
            @click="pick(entry.value)"
          />
        </template>
      </div>
    </c-popover>
  </span>
</template>

<style lang="sass" scoped>
.c-more-sheet
  display: flex
  flex: none
  align-items: center

// rows and widgets stand on the sheet's 8 px gutter; the dividers are the inset hairline of the content
.c-more-sheet__body
  display: flex
  flex-direction: column
  gap: space(1)
  padding: space(2)
  font-variant-numeric: tabular-nums

// the gauges of memory and disk: one grid of four columns [icon · name · bar · figures] that each press target joins as a subgrid, so the bars of
// RAM, VRAM and Onart start and end level though each opens its own window
.c-more-sheet__gauges
  display: grid
  grid-template-columns: auto auto minmax(0, 1fr) auto

// a press target of one or two lines on the shared columns
.c-more-sheet__memory
  display: grid
  grid-template-columns: subgrid
  grid-column: 1 / -1
  align-items: center
  gap: space(2) space(3)
  width: 100%
  padding: space(3)
  +squircle(sm)
  text-align: left
  +hover-layer

// a line of the grid is its own row: `display: contents` hands its four cells to the grid
.c-more-sheet__gauge
  display: contents

.c-more-sheet__icon
  +tone(2, icon)

.c-more-sheet__name
  +text(label, 2)

.c-more-sheet__bar
  min-width: 0

.c-more-sheet__figure
  +text(label, 1)
  white-space: nowrap
  text-align: right
</style>
