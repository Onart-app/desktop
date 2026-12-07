<script setup lang="ts">
import { ref } from 'vue';

import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';

/**
 * `<c-section-header label="Негатив" :open="on" hint="Вимкнути негатив" @toggle="…" />` — the header
 * of a collapsible section: one full-width button in both states, the label on the left
 * and «+» (closed) or «×» (open) in the same right-hand slot, so nothing moves when it toggles; the label keeps its tone open or closed, so a heading is never quieter than the rows under it.
 * The parent keeps the state and shows the body (`toggle` only asks).
 * `dim` steps the label down, for a section that is open but has no effect right now (the hint
 * says why). `lit` steps the label up to the content tone: the section holds something changed, said by tone alone (the hint names it). Attributes (a placing class) land on the button, which is the root.
 */
defineProps<{
  label: string;
  open: boolean;
  /** The tooltip: what a press does, or why the section is dim. */
  hint?: string | undefined;
  dim?: boolean;
  /** The label in the content tone: the section holds a change. */
  lit?: boolean;
}>();

const emit = defineEmits<{ toggle: [] }>();

const button = ref<HTMLElement | null>(null);
</script>

<template>
  <button
    ref="button"
    class="c-section-header"
    :class="{
      'c-section-header_open': open,
      'c-section-header_dim': dim,
      'c-section-header_lit': lit,
    }"
    type="button"
    :aria-expanded="open"
    @click="emit('toggle')"
  >
    <span class="c-section-header__label">{{ label }}</span>
    <span class="c-section-header__icon"><c-icon :name="open ? 'close' : 'add'" /></span>
    <c-tooltip v-if="hint" :target="button" :text="hint" />
  </button>
</template>

<style lang="sass" scoped>
.c-section-header
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(2)
  width: 100%
  height: size(icon-btn)
  text-align: left
  +text(label)

.c-section-header:focus-visible
  +focus-ring

.c-section-header_dim
  +tone(3)

.c-section-header_lit
  +tone(1)

.c-section-header__icon
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  width: size(icon-btn)
  height: size(icon-btn)
  +squircle(sm)
  +tone(2, icon)
  +transition(background-color, color)

.c-section-header:active .c-section-header__icon
  background: var(--row-pressed)

+can-hover()
  .c-section-header:hover .c-section-header__icon
    background: var(--row-hover)
    +tone(1, icon)
</style>
