<script setup lang="ts">
import { computed, ref, useSlots } from 'vue';

import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';

import type { IconName } from '../icons/registry.ts';

/**
 * `<c-nav-row icon="project" label="Банер" count="14" current />` — one row of a navigation list:
 * [icon · label · count]. The left panel's projects and the settings sections are lists
 * of these. The current row has a pressed tint and nothing else; `quiet` is the action row («Новий
 * проєкт»: the label in the secondary tone). With content in the default slot the row is a plain box
 * around it instead of a button (the inline name field). The row is 32 px, 44 on a touch screen and on
 * the phone. The parent mixes its placement on; a count is a ready word (`14`, `500+`) the caller makes.
 * `busy` is a call that works on the thing the row stands for (a project being deleted): the name breathes
 * (opacity only) and `aria-busy` is set, so the wait shows where the user is looking. A `hint` is the row's tooltip
 * (a bubble in the body: it takes no room, the row's height and neighbours stay); without one there is none.
 */
withDefaults(
  defineProps<{
    icon: IconName;
    label: string;
    /** A short word after the label (a frame count); left out while it is empty. */
    count?: string | undefined;
    current?: boolean;
    quiet?: boolean;
    /** A trailing chevron: the row opens a page or a window (the phone menu's «Дисковий простір»). */
    chevron?: boolean;
    busy?: boolean;
    /** The row's tooltip; left out, the row has none. */
    hint?: string | undefined;
    /** The row's long press has a job of its own (a project row opens its menu): a finger's long press shows no hint. */
    noLongPress?: boolean;
  }>(),
  {
    count: undefined,
    current: false,
    quiet: false,
    chevron: false,
    busy: false,
    hint: undefined,
    noLongPress: false,
  },
);

const root = ref<HTMLElement | null>(null);
const slots = useSlots();
const hasSlot = computed(() => slots.default !== undefined);
</script>

<template>
  <component
    :is="hasSlot ? 'div' : 'button'"
    ref="root"
    class="c-nav-row"
    :class="{
      'c-nav-row_button': !hasSlot,
      'c-nav-row_current': current,
      'c-nav-row_quiet': quiet,
      'c-nav-row_busy': busy,
    }"
    :type="hasSlot ? undefined : 'button'"
    :aria-current="current ? 'true' : undefined"
    :aria-busy="busy ? 'true' : undefined"
  >
    <c-icon class="c-nav-row__icon" :name="icon" />
    <slot>
      <span
        class="c-nav-row__name"
        data-cut-ok="a long name in a one-line list row ends in an ellipsis"
        >{{ label }}</span
      >
      <span v-if="count" class="c-nav-row__count" data-testid="count">{{ count }}</span>
    </slot>
    <c-icon v-if="chevron" class="c-nav-row__chevron" name="chevron-right" />
    <c-tooltip v-if="hint" :target="root" :text="hint" :no-long-press="noLongPress" />
  </component>
</template>

<style lang="sass" scoped>
.c-nav-row
  display: flex
  align-items: center
  gap: space(2)
  width: 100%
  height: size(control-sm)
  padding: 0 space(3)
  +squircle(sm)
  +text(body, 1)
  text-align: left
  +transition(background-color)
  +touch
    height: size(touch-target)
  +phone
    height: size(touch-target)

.c-nav-row_button
  +hover-layer

.c-nav-row_current
  +control-fill

.c-nav-row__icon
  flex: none
  +tone(2)

.c-nav-row__name
  flex: 1
  min-width: 0
  +truncate

.c-nav-row__count
  flex: none
  font-variant-numeric: tabular-nums
  +text(hint)

.c-nav-row__chevron
  flex: none
  +tone(2)

.c-nav-row_quiet .c-nav-row__name
  +tone(2)

// a call that works on this row: the name breathes, nothing moves
.c-nav-row_busy .c-nav-row__name
  +animate(c-icon-pulse, pulse, infinite)

+can-hover()
  .c-nav-row_quiet:hover .c-nav-row__name,
  .c-nav-row_quiet:hover .c-nav-row__icon
    +tone(1)
</style>
