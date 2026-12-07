<script setup lang="ts">
import { ref } from 'vue';

import CTooltip from '../c-tooltip/index.vue';

/**
 * `<c-switch v-model="on" label="Доступ з інших пристроїв" />` — a plain on / off switch: the control of a
 * setting that is on or off, in the trailing slot of a `c-setting-row`. A button with `role="switch"` and `aria-checked`, so
 * Space and Enter toggle it and Tab shows its focus ring. Monochrome: on is the near-white accent track with a dark thumb, off a
 * quiet track with a grey thumb. The block places nothing; `label` is its accessible name when no `aria-labelledby` names it.
 * `disabled` is a value that cannot be changed now but may be later in the same view (another device, a right switched off): `aria-disabled`, the
 * tertiary tone, still focusable, a press changes nothing; its `reason` is the tooltip, so the keyboard hears it too.
 */
const props = defineProps<{
  /** The accessible name (the setting's title). */
  label?: string | undefined;
  /** A fact the switch's tooltip says (a state that needs no line of its own); none: no tooltip. */
  hint?: string | undefined;
  /** The value cannot be changed now: the switch is dimmed and takes no press. */
  disabled?: boolean | undefined;
  /** Why it is `disabled`: the tooltip's text in place of `hint`. */
  reason?: string | undefined;
}>();
const button = ref<HTMLElement | null>(null);

/** Whether the switch is on. */
const model = defineModel<boolean>({ default: false });

function toggle(): void {
  if (props.disabled !== true) {
    model.value = !model.value;
  }
}
</script>

<template>
  <button
    ref="button"
    class="c-switch"
    :class="{ 'c-switch_on': model, 'c-switch_disabled': disabled === true }"
    type="button"
    role="switch"
    :aria-checked="model"
    :aria-disabled="disabled === true ? true : undefined"
    :aria-label="label"
    @click="toggle"
  >
    <span class="c-switch__thumb"></span>
    <c-tooltip
      v-if="(disabled === true ? reason : hint) !== undefined"
      :target="button"
      :text="(disabled === true ? reason : hint) ?? ''"
    />
  </button>
</template>

<style lang="sass" scoped>
// the box is as high as its row (`+row`, 32 in none) and the track is painted in the middle of it, so the switch stands level with the
// buttons beside it; the thumb is a child of the box, over the track
.c-switch
  position: relative
  display: inline-block
  flex: none
  width: size(switch-w)
  height: row-h(control-sm)
  --track-top: calc((#{row-h(control-sm)} - #{size(switch-h)}) / 2)
  --thumb: #{icon-ink(2)}

.c-switch::before
  content: ''
  position: absolute
  top: var(--track-top)
  bottom: var(--track-top)
  left: 0
  right: 0
  border-radius: radius(round)
  background: var(--track)
  +transition(background-color)

// the ring hugs the track, not the row-high box
.c-switch:focus-visible
  outline: none
  &::before
    +focus-ring

[data-ring-off] .c-switch:focus-visible::before
  outline: none

.c-switch_on::before
  background: accent()

.c-switch_on
  +can-hover
    &:hover::before
      background: accent()
      +state-layer(hover, true)
  &:active::before
    background: accent()
    +state-layer(pressed, true)

// an off switch under the pointer (or pressed) lights its thumb, the item that slides: the track is a recess and does not react
.c-switch:not(.c-switch_on):active
  --thumb: #{icon-ink(1)}

+can-hover()
  .c-switch:not(.c-switch_on):hover
    --thumb: #{icon-ink(1)}

.c-switch__thumb
  position: absolute
  top: 50%
  left: space(.5)
  width: size(switch-thumb)
  height: size(switch-thumb)
  border-radius: radius(round)
  background: var(--thumb)
  transform: translateY(-50%)
  +transition(transform, background-color)

// a refused switch is dim, in the tertiary tone whichever way it stands, and the pointer does not light it (these outrank the hover rules above)
.c-switch.c-switch_disabled
  cursor: default
  --thumb: #{icon-ink(3)}
  &::before,
  &:active::before
    background: var(--track)
    background-image: none
  &.c-switch_on::before,
  &.c-switch_on:active::before
    background: icon-ink(3)
    background-image: none
  &:not(.c-switch_on):active
    --thumb: #{icon-ink(3)}

+can-hover()
  .c-switch.c-switch_disabled:hover::before
    background: var(--track)
    background-image: none
  .c-switch.c-switch_disabled.c-switch_on:hover::before
    background: icon-ink(3)
    background-image: none
  .c-switch.c-switch_disabled:not(.c-switch_on):hover
    --thumb: #{icon-ink(3)}

.c-switch_on .c-switch__thumb
  background: on-light()
  transform: translate(calc(size(switch-w) - size(switch-thumb) - #{space(1)}), -50%)
</style>
