<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { useActiveDownloads } from '../../../entities/downloads/index.ts';
import { freeLine, headOf, useStorageUsage } from '../../../entities/storage/index.ts';
import { useCloseOnSettings } from '../../../features/settings-nav/index.ts';
import { f, w } from '../../../shared/i18n/index.ts';
import { CIcon, CTooltip } from '../../../shared/ui/index.ts';
import CDiskPopover from '../c-disk-popover/index.vue';

/**
 * `<c-disk-status v-model:open />` — the top bar's disk pill, right of the memory pill: ONE rounded 32 px box as wide as its content, the trigger of the disk window (`c-disk-popover`): the `on-disk` icon and the
 * bytes Onart's own files take («72,0GB»; «…» while the first count is not done). A small orange dot at the icon's corner says the drive that holds most of Onart is short (under a tenth free); the tooltip names the
 * title and the drive's free room. Where no count has ended and none runs, the pill is refused (disabled, the icon alone) and its tooltip says «Не пораховано». Nothing is drawn while the studio has not answered `storage.usage`. The parent owns `open`; on the phone the parent hides the pill (the sheet's rows open the window) and the
 * window stays a sheet. The settings window opens over it: opening it closes this one.
 */
const open = defineModel<boolean>('open', { default: false });

const usage = useStorageUsage();
const downloads = useActiveDownloads();
const files = computed(() => downloads.data.value?.downloads ?? []);
const head = computed(() => headOf(usage.data.value));
const trigger = ref<HTMLElement | null>(null);

const wrap = ref<HTMLElement | null>(null);

const tip = computed(() =>
  [
    w().web.entities.storage.title,
    head.value.counting ? w().web.entities.storage.counting : '',
    head.value.notCounted ? w().web.entities.storage.notCounted : '',
    freeLine(head.value.drive) ?? '',
  ]
    .filter((line) => line !== '')
    .join('\n'),
);

// the window has nothing to show until a count has ended: the mark waits («…») while one runs, and is refused with its reason when none does
watch(
  () => head.value.notCounted,
  (none) => {
    if (none) {
      open.value = false;
    }
  },
);

// the settings window is the one layer over the page: opening it closes the window
useCloseOnSettings(() => {
  open.value = false;
});
</script>

<template>
  <div v-if="usage.data.value !== undefined" ref="wrap" class="c-disk-status" data-testid="disk">
    <button
      ref="trigger"
      class="c-disk-status__trigger"
      type="button"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="tip"
      :disabled="head.notCounted"
      data-testid="disk-trigger"
      @click="open = !open"
    >
      <c-icon class="c-disk-status__icon" name="on-disk" />
      <span v-if="!head.notCounted" class="c-disk-status__figure" data-testid="disk-figure">{{
        head.counting ? w().web.entities.project.loading : f().gb(head.onart)
      }}</span>
      <span
        v-if="head.short"
        class="c-disk-status__dot"
        aria-hidden="true"
        data-testid="disk-dot"
      />
    </button>
    <c-tooltip :target="wrap" :text="tip" />
    <c-disk-popover v-model:open="open" :anchor="trigger" :files="files" />
  </div>
</template>

<style lang="sass" scoped>
// the pill: one box as wide as its content; hover tints it, and it stays lit while the window is open
.c-disk-status
  display: flex
  align-items: center
  font-variant-numeric: tabular-nums
  +top-bar-pill

.c-disk-status__trigger
  position: relative
  flex: none
  +top-bar-pill(trigger)

.c-disk-status__icon
  flex: none
  +tone(2, icon)

.c-disk-status__figure
  flex: none
  white-space: nowrap
  +text(label)

// the short drive's mark: the orange warning dot at the icon's corner, out of the flow
.c-disk-status__dot
  +top-bar-pill(ping)
  background: signal(warning)
</style>
