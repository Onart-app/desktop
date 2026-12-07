<script setup lang="ts">
import { computed, ref } from 'vue';

import { CIcon, CMenu, CTooltip } from '../../../../shared/ui/index.ts';

import type { PlaceButton } from '../../../../entities/memory/index.ts';
import type { MenuEntry } from '../../../../shared/ui/index.ts';

/**
 * `<c-memory-place :button :name @pick />` — the first button of a model row: one icon button in the row's trailing slot
 * that picks where the part is meant to live. Its icon says the chosen place (`button.icon`: «Авто», VRAM, RAM, or the processor), no text; its
 * tooltip is `button.label`; a click opens the shared menu of the three places, each with its icon, the chosen one on the fill (a pick of it
 * changes nothing). `button.disabled` keeps the icon and opens nothing (a load on its way); its
 * reason is the tooltip's second part. The row shows the button with the pointer or the focus on it (its own style; on the touch screen always).
 * The row takes its pick through `pick`.
 */
const props = defineProps<{
  /** The row's place button: its face, the chosen place and the places. */
  button: PlaceButton;
  /** The part's name: the accessible name of the button. */
  name: string;
}>();
const emit = defineEmits<{ pick: [to: PlaceButton['chosen']] }>();

const open = ref(false);
const anchor = ref<HTMLElement | null>(null);

/** The menu: the three places, each with its icon. */
const entries = computed<MenuEntry[]>(() =>
  props.button.options.map((option) => ({
    value: option.to,
    label: option.label,
    icon: option.icon,
  })),
);
/** The tooltip: the place, and why the button cannot open when it cannot. */
const hint = computed(() =>
  props.button.disabled === null
    ? props.button.label
    : `${props.button.label} | ${props.button.disabled}`,
);

/** The menu reports the picked place (single mode); a pick of the chosen place does not come here. */
function pick(value: string | readonly string[] | null): void {
  const option = props.button.options.find((one) => one.to === value);
  if (option !== undefined && option.to !== props.button.chosen) {
    emit('pick', option.to);
  }
}
</script>

<template>
  <button
    ref="anchor"
    class="c-memory-place"
    type="button"
    aria-haspopup="menu"
    :aria-expanded="open"
    :aria-label="`${name}: ${button.label}`"
    :disabled="button.disabled !== null"
    data-testid="place"
    @click="open = !open"
  >
    <c-icon :name="button.icon" />
    <c-tooltip :target="anchor" :text="hint" />
    <c-menu
      v-model:open="open"
      :model-value="button.chosen"
      :anchor="anchor"
      :entries="entries"
      :min-width="176"
      align="end"
      @update:model-value="pick"
    />
  </button>
</template>

<style lang="sass" scoped>
// an icon button of the block's button slot (the tile's 40 px, the slot's `--row-h`; a finger's target is the layer around
// it); the row decides when it shows
.c-memory-place
  +icon-button
  +touch-layer
  &[aria-expanded='true']
    +lit
    +tone(1, icon)
  &:focus-visible
    +focus-ring(true)
  &:disabled
    cursor: default
    +tone(3, icon)
</style>
