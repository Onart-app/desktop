<script setup lang="ts">
import { computed } from 'vue';

import { CIcon, pressedIcon } from '../../../../shared/ui/index.ts';
import { GB_UNIT } from '../../../../shared/lib/index.ts';
import { memoryFiguresOf } from '../memory-labels.ts';

import type { MemoryLight } from '../../../../entities/memory/index.ts';
import type { IconName } from '../../../../shared/ui/index.ts';

/**
 * `<c-memory-figure icon="memory-stick" :light="'held'" :memory />` — one memory in the memory pill: its
 * icon (RAM's processor chip, VRAM's card) and the GB in use beside it, no label and no total (the window has them). The icon says
 * whether that memory holds a model (`light`): `icon-ink(2)` while it does, a heartbeat while one loads (steady under reduced
 * motion), dimmed to `icon-ink(3)` while it holds none; The used figure is the one that moves, in tabular
 * digits: `text-ink(2)` at rest, `text-ink(1)` only on a shortage (`mark`) or a load, `text-ink(3)` while the memory holds none, has no
 * reading or the reading is `stale`; its width is the figure's own (a value that changes may shift the bar, and so may the first reading after the dash) and the gap to the icon is the queue pill's
 * (`space(2)`). `data-figure` (the moving box's name, `ram` / `vram`) names it for tests.
 * The figure is the first thing to give way when the bar narrows, and on the phone (the parent hides `.c-memory-figure__value`); the icon
 * never goes. `pressed` (the window is open) draws the icon filled, and the pill's open state lights the figures (the trigger's mixin). `mark` (a job waits for a model that is not held) draws a hollow dot on the icon's corner. A memory the studio cannot read (`null`, no reading yet) draws a dimmed «—» in its place.
 */
const props = defineProps<{
  /** The memory's icon: the memory module for RAM, the card for VRAM. */
  icon: Extract<IconName, 'memory-stick' | 'gpu'>;
  /** The memory's name for tests and the moving box: `ram` or `vram`. */
  name: 'ram' | 'vram';
  /** Whether a model sits in this memory, is on its way in, or none is. */
  light: MemoryLight;
  /** The memory window is open: the icon draws its filled form. */
  pressed?: boolean;
  /** The reading is an old one (the studio could not take a fresh one): the number dims. */
  stale?: boolean;
  /** A job waits for a model that is not held: the hollow dot stands on the icon's corner (`memory-warning`). */
  mark?: boolean;
  /** What the studio reports (`system.status` `gpu` / `memory`), or none. */
  memory: { totalMb: number; freeMb: number } | null | undefined;
}>();
const figures = computed(() => (props.memory ? memoryFiguresOf(props.memory) : null));
/** A shortage or a load: the number steps up to the brightest text. */
const bright = computed(() => props.mark === true || props.light === 'loading');
</script>

<template>
  <span
    class="c-memory-figure"
    :class="[
      `c-memory-figure_${light}`,
      {
        'c-memory-figure_bright': bright,
        'c-memory-figure_stale': stale,
        'c-memory-figure_pressed': pressed,
        'c-memory-figure_unread': figures === null,
      },
    ]"
  >
    <c-icon class="c-memory-figure__icon" :name="pressed ? pressedIcon(icon) : icon" />
    <span
      v-if="mark"
      class="c-memory-figure__dot"
      aria-hidden="true"
      data-testid="memory-warning"
    />
    <span class="c-memory-figure__value">
      <b class="c-memory-figure__used" :data-figure="name">{{ figures?.used ?? '—' }}</b
      >{{ GB_UNIT }}
    </span>
  </span>
</template>

<style lang="sass" scoped>
.c-memory-figure
  position: relative
  display: inline-flex
  flex: none
  align-items: center
  gap: space(2)

// the icon holds icon-ink(2) at rest, dimmed to icon-ink(3) while the memory holds no model; the heartbeat while one loads
.c-memory-figure__icon
  flex: none
  +tone(2, icon)

.c-memory-figure_empty .c-memory-figure__icon
  +tone(3, icon)

// the queue pill's hollow dot, on the icon's top-right corner (it never touches the figure beside it)
.c-memory-figure__dot
  +top-bar-pill(dot)
  top: 0
  left: size(icon)
  transform: translateX(-100%)

.c-memory-figure_loading .c-memory-figure__icon
  +animate(c-icon-heartbeat, beat, infinite, inout)

// the unit is minor meta
.c-memory-figure__value
  white-space: nowrap
  +text(hint)

// the pill is lit while the window is open (the trigger steps every ink to the brightest, its rule outweighs a lone class): the unit keeps its one step below the number
.c-memory-figure.c-memory-figure_pressed .c-memory-figure__value
  +tone(2)

// the number: text-ink(2) at rest, text-ink(1) only on a shortage or a load, text-ink(3) while the memory holds no model or has no reading;
// a changing figure may shift the bar
.c-memory-figure__used
  +text(label, 2)

.c-memory-figure_empty .c-memory-figure__used
  +tone(3)

.c-memory-figure_bright .c-memory-figure__used
  +tone(1)

.c-memory-figure_unread .c-memory-figure__used,
.c-memory-figure_stale .c-memory-figure__used
  +tone(3)
</style>
