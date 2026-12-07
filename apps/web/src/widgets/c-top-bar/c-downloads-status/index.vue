<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

import { useCloseOnSettings } from '../../../features/settings-nav/index.ts';
import { formatPercent, shortcutKeys } from '../../../shared/lib/index.ts';
import { CIcon, CTooltip } from '../../../shared/ui/index.ts';
import CBarDot from '../c-bar-dot/index.vue';
import CDownloadsPopover from '../c-downloads-popover/index.vue';
import { downloadsOpenKey } from '../queue-keys.ts';
import { useDownloadsState } from '../use-downloads-state.ts';

/**
 * `<c-downloads-status v-model:open />` — the top bar's downloads icon, right of the queue pill (one group): the studio's one download chain
 * across the «Моделі зображень», «LoRA» and «Асистент» catalogs, and nothing else. ONE rounded 32 px box as wide as its content, the
 * trigger of the downloads popover (`c-downloads-popover`): the `install` icon (tertiary at rest, primary while files download)
 * a dot at its top right (`c-bar-dot`: lit while the bytes move, blinking while they stand still) and, only while files download, the percent of the model that runs beside it (as its row in the popover; the whole run stands in the tooltip, and the figure never steps back when
 * a file ends) in a box as wide as «100%». Its tooltip is «Завантаження» at rest and «Завантажується 3 файли | 48MB/s | ≈ 7m» while
 * files download (the speed and the time left once the SPA has counted them; «стоїть» for the speed when the bytes have not moved for 5 s). The list is `models.downloads` with the three
 * `*.download` events patched in (`entities/downloads`; the figures are `useDownloadsState`'s, shared with the phone's «⋯» sheet). Nothing is drawn while the studio has not answered (the queue pill says so).
 * The parent owns `open`. On the phone the parent hides the icon (the «⋯» sheet has the row that opens `open`); the popover stays a sheet and [J] works.
 */
const open = defineModel<boolean>('open', { default: false });

const { files, run, active, stalled, percent, tip, dot, shown } = useDownloadsState();

const trigger = ref<HTMLElement | null>(null);

// the settings window is the one layer over the page: opening it closes the popover
useCloseOnSettings(() => {
  open.value = false;
});

/** [J] opens and closes the list (the open list reads it itself, as its focus is in a dialog); nothing opens while the icon is not drawn. */
function onKeydown(event: KeyboardEvent): void {
  if (
    shown.value &&
    downloadsOpenKey(event, event.target instanceof Element ? event.target : null)
  ) {
    event.preventDefault();
    open.value = !open.value;
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div v-if="shown" class="c-downloads-status" data-testid="downloads">
    <button
      ref="trigger"
      class="c-downloads-status__trigger"
      :class="{ 'c-downloads-status__trigger_counted': active }"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="tip"
      data-testid="downloads-trigger"
      @click="open = !open"
    >
      <c-icon
        class="c-downloads-status__icon"
        :class="{ 'c-downloads-status__icon_active': active }"
        name="install"
      />
      <c-bar-dot :dot="dot" />
      <span v-if="active" class="c-downloads-status__percent" data-testid="downloads-percent">{{
        formatPercent(percent)
      }}</span>
      <c-tooltip :target="trigger" :text="tip" :kbd="shortcutKeys('window.downloads')" />
    </button>
    <c-downloads-popover
      v-model:open="open"
      :anchor="trigger"
      :files="files"
      :rate="run.rate"
      :stalled="stalled"
    />
  </div>
</template>

<style lang="sass" scoped>
// the pill: one box as wide as its content; hover tints it, and it stays lit while the popover is open
.c-downloads-status
  display: flex
  align-items: center
  font-variant-numeric: tabular-nums
  +top-bar-pill

.c-downloads-status__trigger
  position: relative
  flex: none
  +top-bar-pill(trigger)
  // the icon alone: a 32 px square like the bar's other icon controls
  justify-content: center
  width: size(control-sm)
  padding: 0

// with the percent beside the icon: 8 px at the sides
.c-downloads-status__trigger_counted
  width: auto
  padding: 0 space(2)

// at rest nothing downloads: the dimmed tone, the same icon
.c-downloads-status__icon
  flex: none
  +tone(3, icon)

.c-downloads-status__icon_active
  +tone(2, icon)

// the percent takes its real width (tabular digits): the bar moves as the figure gains a digit
.c-downloads-status__percent
  flex: none
  font-variant-numeric: tabular-nums
  +text(label)
  white-space: nowrap
</style>
