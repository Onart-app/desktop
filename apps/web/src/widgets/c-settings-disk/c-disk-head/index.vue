<script setup lang="ts">
import { f, w } from '../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { CDriveBar, CStorageBar, oldBytesOf } from '../../../entities/storage/index.ts';
import { CButton, CIcon, CTooltip, CTopBlock } from '../../../shared/ui/index.ts';

import type { DiskHead, Freeable } from '../../../entities/storage/index.ts';

/**
 * `<c-disk-head :head :freeable :pc @tick-builds @empty-trash />` — the top block of «Дисковий простір»: «Onart займає» with the drive's free room at the right (the orange mark when under a tenth is free),
 * the total with «із <total> на <drive>» (the drive that holds most of Onart's bytes), one bar of the whole drive for each drive Onart uses (Onart, other files, free), the bar by kind with its legend, and under a hairline «Можна звільнити» with its sum and the two buttons:
 * «Старі збірки та кеш» (ticks the engine builds that are not in force and the wheels a stopped install keeps) and «Кошик» (asks to empty the trashes). A button shows only while its sum is above zero, and not on another device (a delete is the PC's own);
 * with nothing to free the line says «нічого». Before the first count the figure reads «Рахується…». The page places it.
 */
const props = defineProps<{
  head: DiskHead;
  freeable: Freeable;
  /** The device is the PC itself: the buttons are drawn. */
  pc: boolean;
}>();
const emit = defineEmits<{ 'tick-builds': []; 'empty-trash': [] }>();

const words = () => w().web.entities.storage;
const total = computed(() => {
  const { drive } = props.head;
  return drive === null || drive.totalBytes === null
    ? ''
    : words().ofDrive(f().gb(drive.totalBytes), drive.drive);
});
const warn = ref<HTMLElement | null>(null);
</script>

<template>
  <c-top-block class="c-disk-head" data-testid="disk-head">
    <div class="c-disk-head__main">
      <div class="c-disk-head__line">
        <span class="c-disk-head__label">{{ words().onartTakes }}</span>
        <span v-if="head.short" ref="warn" class="c-disk-head__warn" data-testid="disk-warning">
          <c-icon name="alert" />
          <c-tooltip :target="warn" :text="words().shortWarning" />
        </span>
      </div>
      <div class="c-disk-head__line">
        <span class="c-disk-head__figure">{{
          head.counting
            ? words().counting
            : head.notCounted
              ? words().notCounted
              : f().gb(head.onart)
        }}</span>
        <span class="c-disk-head__total">{{ total }}</span>
      </div>
      <div v-if="head.drives.length > 0" class="c-disk-head__drives" data-testid="disk-drives">
        <c-drive-bar v-for="one in head.drives" :key="one.drive" :drive="one" />
      </div>
      <c-storage-bar :shares="head.shares" />
    </div>
    <template #foot>
      <div class="c-disk-head__freeable" data-testid="disk-freeable">
        <div class="c-disk-head__sum">
          <span class="c-disk-head__label">{{ words().freeable }}</span>
          <span class="c-disk-head__value">{{
            freeable.total > 0 ? f().gb(freeable.total) : words().nothing
          }}</span>
        </div>
        <div v-if="pc" class="c-disk-head__acts">
          <c-button
            v-if="oldBytesOf(freeable) > 0"
            compact
            quiet
            data-testid="disk-old-builds"
            @click="emit('tick-builds')"
          >
            <c-icon name="engine" />{{ words().oldBuilds(f().gb(oldBytesOf(freeable))) }}
          </c-button>
          <c-button
            v-if="freeable.trashBytes > 0"
            compact
            quiet
            danger
            data-testid="disk-empty-trash"
            @click="emit('empty-trash')"
          >
            <c-icon name="delete-forever" />{{ words().trashButton(f().gb(freeable.trashBytes)) }}
          </c-button>
        </div>
      </div>
    </template>
  </c-top-block>
</template>

<style lang="sass" scoped>
.c-disk-head__main
  display: flex
  flex-direction: column
  gap: space(2)
  +page-padding

.c-disk-head__line
  display: flex
  align-items: baseline
  gap: space(3)
  min-width: 0

.c-disk-head__label
  flex: 1
  min-width: 0
  +text(label)

// the warning is orange and an icon (red marks and orange warns never colour text)
.c-disk-head__warn
  display: inline-flex
  color: signal(warning)

.c-disk-head__figure
  +text(figure)
  font-variant-numeric: tabular-nums

.c-disk-head__total
  +text(hint)

// one whole-disk bar per drive Onart uses, the head drive first
.c-disk-head__drives
  display: flex
  flex-direction: column
  gap: space(3)

.c-disk-head__freeable
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(3)
  +page-padding

.c-disk-head__sum
  display: flex
  flex: 1 1 auto
  flex-direction: column
  gap: space(1)
  min-width: 0

.c-disk-head__value
  +text(value)

// the buttons wrap under the label on a narrow window and on the phone
.c-disk-head__acts
  display: flex
  flex-wrap: wrap
  gap: space(2)
  // on the phone they stand under the label: a compact quiet button holds its own side padding, so the first picture stands on the page's left line
  +phone
    +words-on-line(space(3))
</style>
