<script setup lang="ts">
import { ref } from 'vue';

import { CIcon } from '../../../shared/ui/index.ts';

/**
 * `<c-workspace-trigger :open>name</c-workspace-trigger>` — the button that opens a workspace menu: the name and the
 * menu's chevron, with an optional `lead` before them (the session head's tile). One look for the panel's head and the session's head, so
 * the two stay one shape: 32 px high (a 44 px target on the phone), the name in the panel's title type, the chevron
 * tertiary and brightening under the pointer and while `open`; a focus ring on the box. Attributes (`data-testid`, a placing class,
 * `@click`) land on the button, which is the root; `el` is the element the menu hangs from.
 */
defineProps<{
  /** The menu this button opens is open: `aria-expanded`, the chevron lit. */
  open: boolean;
}>();

const root = ref<HTMLElement | null>(null);

defineExpose({
  /** The element the menu hangs from. */
  el: root,
});
</script>

<template>
  <button
    ref="root"
    class="c-workspace-trigger"
    :class="{ 'c-workspace-trigger_open': open }"
    type="button"
    aria-haspopup="menu"
    :aria-expanded="open"
  >
    <slot name="lead" />
    <span
      class="c-workspace-trigger__name"
      data-cut-ok="the workspace name is the first to end in an ellipsis in a short bar"
      ><slot
    /></span>
    <c-icon class="c-workspace-trigger__chevron" name="chevron-down" />
  </button>
</template>

<style lang="sass" scoped>
.c-workspace-trigger
  display: inline-flex
  align-items: center
  gap: space(1)
  min-width: 0
  height: row-h(icon-btn)
  padding: 0
  +squircle(sm)
  cursor: pointer
  // a finger's target on the phone is the layer around the head's one-height box
  +touch-layer(row-h(icon-btn), y)
  &:focus-visible
    +focus-ring()

.c-workspace-trigger__name
  +panel-title

.c-workspace-trigger__chevron
  flex: none
  +tone(3)
  +transition(color)

.c-workspace-trigger_open .c-workspace-trigger__chevron
  +tone(1)

+can-hover()
  .c-workspace-trigger:hover .c-workspace-trigger__chevron
    +tone(1)
</style>
