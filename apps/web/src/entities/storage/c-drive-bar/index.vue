<script setup lang="ts">
import { f, w } from '../../../shared/i18n/index.ts';
import { CSegments, CTooltip } from '../../../shared/ui/index.ts';
import { computed, ref } from 'vue';

import type { WholeDrive } from '../storage-view.ts';

/**
 * `<c-drive-bar :drive />` — one drive as a whole: a bar to the drive's total in three parts, Onart (its read-only folders a lighter shade, named in the tooltip), the other files and the free room (the empty track),
 * and under it a line with the drive's letter and the three sizes split by thin hairlines. While a place of the drive is still counted the other files' part is not told apart yet and the line says «Рахується…» in its place;
 * a drive that gave no size draws no bar and says it did not answer next to Onart's own bytes. The parent places it.
 */
const props = defineProps<{ drive: WholeDrive }>();

const words = () => w().web.entities.storage;
const onartSize = computed(() => f().gb(props.drive.onart + props.drive.readOnly));
const readOnlyHint = computed(() =>
  props.drive.readOnly > 0 ? words().readOnlyPart(f().gb(props.drive.readOnly)) : '',
);
const onartItem = ref<HTMLElement | null>(null);
const parts = computed(() => [
  { kind: 'onart', share: props.drive.shares.onart },
  { kind: 'read-only', share: props.drive.shares.readOnly },
  { kind: 'other', share: props.drive.shares.other },
  { kind: 'free', share: props.drive.shares.free },
]);
</script>

<template>
  <div class="c-drive-bar" data-testid="drive-bar">
    <span v-if="drive.answered" class="c-drive-bar__track" role="img" aria-hidden="true">
      <c-segments class="c-drive-bar__fill" :parts="parts" />
    </span>
    <ul class="c-drive-bar__legend" role="list">
      <li class="c-drive-bar__item c-drive-bar__item_drive">{{ drive.drive }}</li>
      <li ref="onartItem" class="c-drive-bar__item" data-testid="drive-onart">
        <i class="c-drive-bar__swatch c-drive-bar__swatch_onart" />
        {{ words().onartPart }} {{ onartSize }}
        <c-tooltip :target="onartItem" :text="readOnlyHint" />
      </li>
      <li v-if="!drive.answered" class="c-drive-bar__item" data-testid="drive-no-answer">
        {{ words().noAnswer }}
      </li>
      <li v-else-if="drive.counting" class="c-drive-bar__item" data-testid="drive-counting">
        {{ words().counting }}
      </li>
      <li v-else class="c-drive-bar__item" data-testid="drive-other">
        <i class="c-drive-bar__swatch c-drive-bar__swatch_other" />
        {{ words().otherFiles }} {{ f().gb(drive.other) }}
      </li>
      <li v-if="drive.answered" class="c-drive-bar__item" data-testid="drive-free">
        <i class="c-drive-bar__swatch c-drive-bar__swatch_free" />
        {{ words().freePart }} {{ f().gb(drive.free) }}
      </li>
    </ul>
  </div>
</template>

<style lang="sass" scoped>
.c-drive-bar
  display: flex
  flex-direction: column
  // the track stands a step under its own legend, which keeps the two bars (the parent's gap) parted from each other
  gap: space(1)

.c-drive-bar__track
  display: block
  height: space(3)
  padding: space(.5)
  border-radius: radius(xs)
  +track

.c-drive-bar__fill
  height: 100%
  overflow: hidden
  border-radius: radius(xs)

// Onart wears the full ink (the accent), its read-only folders a lighter shade, the other files a grey; the free room is the empty track.
// The tones are the kinds' own steps, so the bars of the section agree
.c-drive-bar__fill :deep([data-kind='onart']),
.c-drive-bar__fill :deep([data-kind='read-only']),
.c-drive-bar__fill :deep([data-kind='other']),
.c-drive-bar__swatch
  background: text-ink(1)

.c-drive-bar__fill :deep([data-kind='onart']),
.c-drive-bar__swatch_onart
  opacity: kind-tone(diffusion)

.c-drive-bar__fill :deep([data-kind='read-only'])
  opacity: kind-tone(helper)

.c-drive-bar__fill :deep([data-kind='other']),
.c-drive-bar__swatch_other
  opacity: kind-tone(cache)

.c-drive-bar__legend
  display: flex
  flex-wrap: wrap
  align-items: center
  gap: space(1) 0
  margin: 0
  padding: 0
  list-style: none
  +text(hint, 2)
  +phone(column-gap, space(4))

.c-drive-bar__item
  display: inline-flex
  align-items: center
  gap: space(2)
  min-width: 0
  white-space: nowrap

// the thin line inside a line of text, in place of «·»
.c-drive-bar__item:not(:first-child)
  margin-left: space(3)
  padding-left: space(3)
  +hairline(left)
  // the line shows no hairline that could wrap to the start of a row: on the phone the items part by their gap
  +phone(margin-left, 0)
  +phone(padding-left, 0)
  +phone(box-shadow, none)

.c-drive-bar__item_drive
  +text(label)

.c-drive-bar__swatch
  display: block
  flex: none
  width: space(2)
  height: space(2)
  border-radius: radius(xs)

// the free swatch is the track's own outline: an empty box
.c-drive-bar__swatch_free
  background: var(--track)
</style>
