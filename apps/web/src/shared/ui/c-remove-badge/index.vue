<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';

import CIcon from '../icons/c-icon/index.vue';
import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-remove-badge label="Зобр. 2: Прибрати" @click="…" />` — the remove mark of a stacked item (the references, the base and its mask,
 * the viewer's versions): a round `size(icon)` button on a red fill (`signal(danger, backing)`), a ✕ in `text-ink(1)`, ringed `size(ring)`
 * in the colour of the surface under the stack (`--stack-ring`, set by the host; the panel's by default) so it stands clear of the circles it
 * overlaps. The button is its own root: the host places it (the circle's top-right edge, at 45°) and reveals it (under the pointer or
 * focus, inside `+can-hover`) through classes on the same node; a touch screen draws none (a long press opens the item's menu). `label` is the
 * tooltip and the accessible name, the host's, per item, so the pointer on the badge hears what a press does and not what the item under it says;
 * `over` tells the host when the pointer or the focus is on it, so the item can hold its own hint back. The press is a plain `click`.
 */
defineProps<{
  /** What the press does, for the item it sits on: the tooltip and the accessible name. */
  label: string;
}>();
const emit = defineEmits<{
  /** The pointer or the focus came onto the badge (`true`) or left it. */
  over: [on: boolean];
}>();

const button = ref<HTMLElement | null>(null);

// a badge that goes from under the pointer (its item was removed) fires no leave: the item would stay silent
onBeforeUnmount(() => {
  emit('over', false);
});
</script>

<template>
  <button
    ref="button"
    class="c-remove-badge"
    type="button"
    :aria-label="label"
    @pointerenter="emit('over', true)"
    @pointerleave="emit('over', false)"
    @focus="emit('over', true)"
    @blur="emit('over', false)"
  >
    <c-icon name="close" />
    <c-tooltip :target="button" :text="label" />
  </button>
</template>

<style lang="sass" scoped>
.c-remove-badge
  display: grid
  place-items: center
  width: size(icon)
  height: size(icon)
  padding: 0
  border-radius: 50%
  corner-shape: round
  background: signal(danger, backing)
  +tone(1)
  // the ring is an outline: it takes no room and follows the round edge
  outline: size(ring) solid var(--stack-ring, #{surface(panel)})
  cursor: pointer
  &:focus-visible
    +focus-ring
</style>
