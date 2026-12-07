<script setup lang="ts">
import { ref } from 'vue';

import { chipIcon } from '../../../entities/memory/index.ts';
import { CIcon, CMenu, CTooltip } from '../../../shared/ui/index.ts';

import type { ChipPlace, ChipSaying } from '../../../entities/memory/index.ts';
import type { IconName, MenuEntry } from '../../../shared/ui/index.ts';

/**
 * `<c-place-chip :icon :place :saying :entries :tip :pressable @pick />` — one part in the settings' row of places: the
 * role's icon and the place's (`chipIcon`: the studio's choice for «Авто», the video card for VRAM, the memory module for RAM, the
 * processor for «Процесор») in the chip look, the part's name and where it will load in the tooltip (`tip`, a name alone says nothing
 * here). A press opens the shared menu of `entries` («Авто» among them) and emits the place picked. Every chip off the PC is a fact
 * (`pressable` false): the same fill with no hover. Nothing here loads: this is only a setting, and it does not depend on the group's switch.
 */
const props = defineProps<{
  /** The role's icon: what the part is. */
  icon: IconName;
  /** Where the part is meant to load or runs. */
  place: ChipPlace;
  /** What the chip's words say: where the part rests, or where it runs. */
  saying: ChipSaying;
  /** The menu's rows, one per place. */
  entries: readonly MenuEntry[];
  /** The tooltip, and the accessible name of the chip. */
  tip: string;
  /** A press opens the menu (the PC); false = a fact. */
  pressable: boolean;
}>();
const emit = defineEmits<{ pick: [place: ChipPlace] }>();
// the menu is a sibling of the chip: the attributes (the test id) belong to the chip
defineOptions({ inheritAttrs: false });

const chip = ref<HTMLElement | null>(null);
const open = ref(false);

/** The menu reports a string (single mode); a pick of the chosen place changes nothing. */
function pick(value: string | readonly string[] | null): void {
  if (
    value === 'auto' ||
    value === 'vram' ||
    value === 'ram' ||
    value === 'cpu' ||
    value === 'partial'
  ) {
    if (value !== props.place) {
      emit('pick', value);
    }
  }
}
</script>

<template>
  <component
    :is="pressable ? 'button' : 'span'"
    ref="chip"
    v-bind="$attrs"
    class="c-place-chip"
    :class="{ 'c-place-chip_fact': !pressable }"
    :type="pressable ? 'button' : undefined"
    :aria-label="tip"
    :aria-haspopup="pressable ? 'menu' : undefined"
    @click="pressable && (open = !open)"
  >
    <c-icon :name="icon" />
    <c-icon :name="chipIcon(place, saying)" />
    <c-tooltip :target="chip" :text="tip" />
  </component>
  <c-menu
    v-if="pressable"
    v-model:open="open"
    :anchor="chip"
    :entries="entries"
    :model-value="place"
    @update:model-value="pick"
  />
</template>

<style lang="sass" scoped>
// the chip look of the row's controls on the control fill (lifted under the pointer), as tall as the segmented beside it; the label at
// rest in the second text step, the first under the pointer
.c-place-chip
  +chip
  gap: space(1)
  height: size(control-sm)
  cursor: pointer
  +control-fill
  +tone(2)
  +can-hover
    &:hover
      +tone(1)
  &:focus-visible
    +focus-ring(true)

// a fact: no press, the fill stays
.c-place-chip_fact
  cursor: default
  +still(var(--control))
  +can-hover
    &:hover
      +tone(2)
</style>
