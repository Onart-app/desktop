<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { barOf } from '../../../../entities/memory/index.ts';
import { PHONE_QUERY, useMediaQuery } from '../../../../shared/lib/index.ts';
import { CDivider, CIconButton } from '../../../../shared/ui/index.ts';
import CMemoryBlock from '../c-memory-block/index.vue';
import CMemoryPlace from '../c-memory-place/index.vue';
import CMemoryWeight from '../c-memory-weight/index.vue';

import type { MemoryButton, PartRow, PlaceButton } from '../../../../entities/memory/index.ts';

/**
 * `<c-memory-part :row :tip @place @act @restart @link />` — one row of the memory window: a `c-memory-block`, the one shape of every
 * block of the window. The icon is the role's (the alert, in the danger tone, on a failed row), line 1 the name and the buttons at its right
 * edge, line 2 (12 px) the size behind the icon of where it sits (the card, the memory module; a part held in two places writes two icon-and-weight pairs, each with its tooltip), the state word (none
 * with a part out of memory) and the figures, set off by hairlines; a failed row ends with its link to the settings part that holds the cause. The
 * buttons are two: the place (`c-memory-place`: where the part lives, a menu of «Авто», VRAM and RAM) and the memory act (`row.action.memory`:
 * «У памʼять» while the part is out, «З памʼяті» while it is held, `close` while its load runs); a stale helper's restart comes before them.
 * The place and the load take no room at rest and slide in with the pointer or the focus on the row; the unload of a held part and the stop of a load show at rest. A load draws its bar
 * under line 2 (`barOf`). The tooltip is `tip` (`tipOf`), on the size figure on the PC, so it never covers the next group, and on the whole row for a finger's
 * long press; each button has its own hint. The row takes focus by script (`data-memory-row`); the memory button carries `data-memory-action`, which [Enter] presses.
 */
const props = defineProps<{ row: PartRow; tip: string }>();
const emit = defineEmits<{
  place: [to: PlaceButton['chosen']];
  act: [act: MemoryButton['act']];
  restart: [];
  link: [section: 'models' | 'llm'];
}>();
const phone = useMediaQuery(PHONE_QUERY);
/** Something stands on line 2 before the figures (a size, the weights or the word), so the first figure is set off by a hairline; a part with no size starts with its figure. */
const startsBefore = computed(
  () => props.row.lead.length > 0 || props.row.split.length > 0 || props.row.word !== '',
);
/** The pointer finds the tooltip on the size; a row with no size lends it to its word. */
const wordCarriesTip = computed(
  () => !phone.value && props.row.lead.length === 0 && props.row.split.length === 0,
);
/** The block asks for its second button: the failed row's way to the settings. */
function openLink(): void {
  if (props.row.link !== null) {
    emit('link', props.row.link.section);
  }
}
</script>

<template>
  <li class="c-memory-part" :class="`c-memory-part_${row.tone}`">
    <c-memory-block
      data-memory-row
      :data-testid="`part-${row.key}`"
      :data-state="row.word"
      :icon="row.icon"
      :danger="row.tone === 'danger'"
      :title="row.name"
      :bar="barOf(row)"
      :value="row.progress"
      :label="row.name"
      :tip="tip"
      :link="row.link === null ? null : w().web.widgets.cTopBar.memory.open(row.link.label)"
      @link="openLink"
    >
      <template #act>
        <c-icon-button
          v-if="row.action.restart !== null"
          class="c-memory-part__action"
          icon="restart"
          :label="row.action.restart.label"
          :reason="row.action.restart.disabled ?? undefined"
          data-testid="restart"
          @click="emit('restart')"
        />
        <c-memory-place
          v-if="row.action.place !== null"
          class="c-memory-part__action"
          :button="row.action.place"
          :name="row.name"
          @pick="(to) => emit('place', to)"
        />
        <c-icon-button
          v-if="row.action.memory !== null"
          :class="{ 'c-memory-part__action': !row.action.memory.rest }"
          :icon="row.action.memory.icon"
          :label="row.action.memory.label"
          :reason="row.action.memory.disabled ?? undefined"
          :data-testid="`memory-${row.action.memory.act}`"
          data-memory-action
          @click="emit('act', row.action.memory.act)"
        />
      </template>
      <template #desc>
        <template v-for="size in row.lead" :key="size">
          <c-memory-weight
            class="c-memory-part__size"
            :text="size"
            :icon="row.place ?? undefined"
            :tip="phone ? '' : tip"
            data-testid="part-size"
          />
          <c-divider v-if="row.word !== '' || row.figures.length > 0" variant="vertical" />
        </template>
        <template v-for="(one, at) in row.split" :key="`${one.text}:${String(at)}`">
          <c-memory-weight
            class="c-memory-part__size"
            :text="one.text"
            :icon="one.icon"
            :tip="one.tip"
          />
        </template>
        <c-divider
          v-if="row.split.length > 0 && (row.word !== '' || row.figures.length > 0)"
          variant="vertical"
        />
        <template v-if="row.word !== ''">
          <c-memory-weight
            v-if="wordCarriesTip"
            class="c-memory-part__word"
            :text="row.word"
            :tip="tip"
            data-testid="part-word"
          />
          <span v-else class="c-memory-part__word">{{ row.word }}</span>
        </template>
        <template v-for="(figure, at) in row.figures" :key="figure">
          <c-divider v-if="at > 0 || startsBefore" variant="vertical" />
          <span class="c-memory-part__figure">{{ figure }}</span>
        </template>
      </template>
    </c-memory-block>
  </li>
</template>

<style lang="sass" scoped>
// the place, the load and the restart take no room at rest: they slide in with the pointer or focus on the row, or while the place menu is open (the
// block's text gives way and is cut again); a touch screen always shows them. The unload of a held part and the stop of a load carry no such class: they show at rest
.c-memory-part__action
  +can-hover
    max-width: 0
    overflow: hidden
    opacity: 0
    pointer-events: none
    +transition(max-width, opacity)
    &[aria-expanded='true']
      max-width: size(memory-btn)
      opacity: 1
      pointer-events: auto

.c-memory-part
  +can-hover
    &:hover .c-memory-part__action,
    &:focus-within .c-memory-part__action
      max-width: size(memory-btn)
      opacity: 1
      pointer-events: auto

// a part of line 2 is whole or gone (the overflow rule in `fitRow`, which leaves room for the settings button): the size and the word never
// shrink; a figure that still does not fit is cut to «…» (all of it is in the tooltip)
.c-memory-part__size,
.c-memory-part__word
  flex: none

.c-memory-part__figure
  flex: 0 1 auto
  min-width: 0
  +truncate

.c-memory-part_tertiary .c-memory-part__word
  +tone(3)
</style>
