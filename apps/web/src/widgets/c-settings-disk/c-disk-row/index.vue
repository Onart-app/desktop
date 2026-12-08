<script setup lang="ts">
import { f, w } from '../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { KIND_ICONS } from '../../../entities/storage/index.ts';
import { CIcon, CProgress, CSharedMark, CTooltip } from '../../../shared/ui/index.ts';
import { splitName } from '../disk-rows.ts';

import type { RowState } from '../disk-rows.ts';
import type { StorageKind } from '@onart/contracts';

/**
 * `<c-disk-row :state="'tick'" :kind label line :bytes :share :ticked @press />` — one row of «Що займає місце»: a lead cell (a tick circle where he can delete the row, else the kind's icon),
 * the name over its «kind · drive · folder» line, a bar against the largest row (not on the phone) and the size. A `tick` row is a button that toggles its tick (the lit row is the ticked one);
 * a `trash` row is a button whose press asks to empty the trash and whose tail is the emptying icon; a `locked` row is a plain line in the secondary tone (a build in use, a cache that cleans
 * itself). A long name is cut in the middle (the end stays) and stands whole in the tooltip; the facts line is never cut, it takes a second line. The page lists it.
 */
const props = defineProps<{
  state: RowState;
  kind: StorageKind;
  label: string;
  /** The second line, already in words. */
  line: string;
  /** The other models that need the row's file: the shared mark after the name names them; none: no mark. */
  holders: readonly string[];
  bytes: number;
  /** The bar: this row's bytes against the largest, 0 to 1. */
  share: number;
  ticked: boolean;
}>();
const emit = defineEmits<{ press: [] }>();

const root = ref<HTMLElement | null>(null);
const name = computed(() => splitName(props.label));
const pressable = computed(() => props.state !== 'locked');
const emptyHint = computed(() => w().web.widgets.cSettingsDisk.emptyTrashHint);
</script>

<template>
  <component
    :is="pressable ? 'button' : 'div'"
    ref="root"
    class="c-disk-row"
    :class="{ 'c-disk-row_locked': state === 'locked', 'c-disk-row_ticked': ticked }"
    :type="pressable ? 'button' : undefined"
    :aria-pressed="state === 'tick' ? ticked : undefined"
    data-testid="disk-row"
    @click="pressable && emit('press')"
  >
    <span v-if="state === 'tick'" class="c-disk-row__tick" aria-hidden="true">
      <c-icon v-if="ticked" name="check" />
    </span>
    <c-icon v-else class="c-disk-row__kind" :name="KIND_ICONS[kind]" />
    <span class="c-disk-row__main">
      <span class="c-disk-row__name">
        <span class="c-disk-row__text"
          ><span
            class="c-disk-row__head"
            data-cut-ok="a long name cuts its head and keeps its tail, the whole name in the tooltip"
            >{{ name.head }}</span
          ><span v-if="name.tail !== ''" class="c-disk-row__tail">{{ name.tail }}</span></span
        >
        <c-shared-mark :holders="holders" />
      </span>
      <span class="c-disk-row__line">{{ line }}</span>
    </span>
    <c-progress class="c-disk-row__bar" :value="share" :label="label" />
    <span class="c-disk-row__size">{{ f().gb(bytes) }}</span>
    <c-icon v-if="state === 'trash'" class="c-disk-row__act" name="delete-forever" />
    <c-tooltip :target="root" :text="state === 'trash' ? `${label} | ${emptyHint}` : label" />
  </component>
</template>

<style lang="sass" scoped>
.c-disk-row
  display: flex
  align-items: center
  gap: space(3)
  width: 100%
  min-width: 0
  text-align: left
  +page-padding
  +hover-layer

// a row with no press has no hover and reads quieter: nothing to do here
.c-disk-row_locked
  cursor: default
  +text(value, 2)

// the ticked row is the lit one
.c-disk-row_ticked
  +lit

// the tick: an empty circle; the ticked one is the accent with its check
.c-disk-row__tick
  display: grid
  flex: none
  place-items: center
  width: size(icon)
  height: size(icon)
  border: size(ring) solid icon-ink(3)
  border-radius: radius(round)
  box-sizing: border-box

.c-disk-row_ticked .c-disk-row__tick
  border-color: transparent
  background: accent()
  color: on-light()

.c-disk-row__kind
  flex: none
  +tone(2, icon)

.c-disk-row__main
  display: flex
  flex: 1
  flex-direction: column
  min-width: 0

.c-disk-row__name
  display: flex
  gap: space(2)
  align-items: center
  min-width: 0
  +text(value)

.c-disk-row_locked .c-disk-row__name
  +text(value, 2)

// the cut can fall on a space, at the end of the head or the start of the tail: it is kept, so the two never run together
.c-disk-row__head
  min-width: 0
  +truncate
  white-space: pre

.c-disk-row__tail
  flex: none
  white-space: pre

// the name's text (the cut head and the kept tail) and the shared mark after it, a gap apart
.c-disk-row__text
  display: flex
  min-width: 0

// the facts read whole: a line too long for a phone's row takes two
.c-disk-row__line
  +text(hint)

// the bar against the largest row: a fixed share of the row, never on the phone
.c-disk-row__bar
  flex: 0 0 25%
  min-width: 0
  +phone(display, none)

.c-disk-row__size
  flex: none
  text-align: right
  +text(value)
  font-variant-numeric: tabular-nums

.c-disk-row__act
  flex: none
  +tone(2, icon)
</style>
