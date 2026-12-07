<script setup lang="ts">
import { ref } from 'vue';

import { PHONE_QUERY, useMediaQuery } from '../../../../shared/lib/index.ts';
import { CIcon, CIconButton, CProgress, CTooltip } from '../../../../shared/ui/index.ts';

import type { BlockBar } from '../../../../entities/memory/index.ts';
import type { IconName } from '../../../../shared/ui/index.ts';

/**
 * `<c-memory-block icon title :bar :value label tip :link>` with the slots `act` and `desc` — the one shape of every block of the memory window
 * (the engine's and each part's), whatever its facts: the icon (20 px) at the left on a square tile of the icon buttons' size (`size(memory-btn)`, the sidebar square's 40; `+icon-tile`); line 1 the title and, at the right
 * edge, the first button (`act`, a slot as high as the tile and as wide as the buttons in it: a button that is not there takes no room; every icon button inside, the gear too, is that size), which stands across both lines, on their
 * centre; line 2 the description (`desc`, up to the buttons' column); a block with a `link` (a failed part's way to the settings part that holds the cause) adds a second icon button, the settings gear, at the slot's right edge, its tooltip the `link` text; under both lines, from the icon's left edge to the block's right edge, the bar's slot, only while `bar` says (`value` fills to 0–1,
 * `travel` runs along it for a wait with no figure). The two lines stand at the top of the block, in the room a block of `--memory-row-h` leaves them, and never move with the facts: a bar takes its own 12 px below them, across the block's whole width, and the block grows down by it (the blocks below move down, the gaps stay); what may need showing is a tooltip, never a new line.
 * `danger` draws the alert icon in the danger tone in the icon's place. `tip` is the block's tooltip for a finger (a long press on the block, the
 * bubble over it; on the PC the targets inside the description keep their own). The block takes focus by script (`data-memory-row`, set by the
 * parent with the test id). The parent fills the slots; the first button's tooltip is its own.
 */
defineProps<{
  icon: IconName;
  /** The facts are a failure: the alert icon, in the danger tone. */
  danger?: boolean;
  title: string;
  bar: BlockBar;
  /** How far, 0–1, for `bar` `value`. */
  value?: number | null;
  /** The bar's accessible name. */
  label: string;
  /** The block's tooltip for a long press on the phone; empty for none. */
  tip: string;
  /** The second button's tooltip («Відкрити «Моделі»»), or null for none. */
  link: string | null;
}>();
const emit = defineEmits<{ link: [] }>();
defineSlots<{ act?: () => unknown; desc?: () => unknown }>();

const phone = useMediaQuery(PHONE_QUERY);
const root = ref<HTMLElement | null>(null);
</script>

<template>
  <div
    ref="root"
    class="c-memory-block"
    :class="{ 'c-memory-block_bare': bar === 'none' }"
    tabindex="-1"
  >
    <c-tooltip :target="phone ? root : null" :text="tip" />
    <span class="c-memory-block__tile">
      <c-icon :class="{ 'c-memory-block__icon_danger': danger }" :name="danger ? 'alert' : icon" />
    </span>
    <span class="c-memory-block__title">{{ title }}</span>
    <div class="c-memory-block__act">
      <slot name="act" />
      <c-icon-button
        v-if="link !== null"
        icon="settings"
        :label="link"
        data-testid="block-link"
        @click.stop="emit('link')"
      />
    </div>
    <div class="c-memory-block__desc"><slot name="desc" /></div>
    <div v-if="bar !== 'none'" class="c-memory-block__bar">
      <c-progress :value="bar === 'value' ? (value ?? null) : null" :label="label" />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// icon | text | buttons; line 1 (24 px, 32 on the phone), line 2 (16), a gap, the bar's slot (8): the lines stand at the top, `space(1)` from it
// (a block of `--memory-row-h` is exactly those two lines and that room above and below), and the bar's 12 px come under them, so the block
// grows down and the lines never move. The first button stands across both lines, centred on them, so line 2 ends at its column; a block
// with a second button gives it line 2 of that column and the first keeps line 1
.c-memory-block
  --memory-line-h: #{size(icon-btn-sm)}
  // the icon tile and the buttons are one size, the sidebar square's
  --memory-tile: #{size(memory-btn)}
  position: relative
  display: grid
  grid-template-columns: var(--memory-tile) minmax(0, 1fr) auto
  grid-template-rows: var(--memory-line-h) auto space(1) space(2)
  grid-template-areas: 'icon title .' 'icon desc .' 'gap gap gap' 'bar bar bar'
  align-content: start
  column-gap: space(2)
  flex: none
  min-height: var(--memory-row-h)
  box-sizing: border-box
  padding: space(1) space(1) space(1) space(2)
  font-variant-numeric: tabular-nums
  +squircle(sm)
  +phone
    --memory-line-h: #{size(icon-btn)}
  &.c-memory-block_bare
    grid-template-rows: var(--memory-line-h) auto
    grid-template-areas: 'icon title .' 'icon desc .'
  &:focus-visible
    +focus-ring(true)

// the icon's tile shares the two lines' centre
.c-memory-block__tile
  grid-area: icon
  align-self: center
  +icon-tile(var(--memory-tile))
  // a failure: the danger tone on an icon that keeps its size (red never colours text)
  .c-memory-block__icon_danger
    +alert-icon

.c-memory-block__title
  grid-area: title
  align-self: center
  +text(label, 1)
  +truncate

// the buttons' slot: as wide as the buttons in it (a model row's place and memory buttons, the engine's gear and its play), a button that is not there takes no room; the buttons inside read it as their row (`--row-h`), so every icon button of a block is the tile's size
.c-memory-block__act
  grid-area: 1 / 3 / 3
  align-self: center
  display: flex
  align-items: center
  justify-content: flex-end
  height: var(--memory-tile)
  --row-h: var(--memory-tile)

// line 2: the facts set off by hairlines, cut by the script (`fitRow`) to fit; what still does not fit is cut at the end
.c-memory-block__desc
  grid-area: desc
  display: flex
  align-items: baseline
  gap: space(2)
  min-width: 0
  +text(label)
  white-space: nowrap
  overflow: hidden

// the bar runs from under the icon to the block's right edge; it is there only while the block shows one
.c-memory-block__bar
  grid-area: bar
  min-width: 0
</style>
