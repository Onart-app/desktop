<script setup lang="ts">
import { w } from '../../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { autoModeWord } from '../../../../entities/memory/index.ts';
import { CSwitch, CTooltip } from '../../../../shared/ui/index.ts';
import CMemoryPart from '../c-memory-part/index.vue';

import type { MemoryButton, PartRow, PlaceButton } from '../../../../entities/memory/index.ts';

/** A row of the group with its tooltip text. */
export interface GroupItem {
  row: PartRow;
  tip: string;
}

/**
 * `<c-memory-group :title :mode :can-flip :items />` — one group of the memory window: a head
 * (32 px; 44 px on the phone, `--memory-head-h`, which the window sets) in the list-head type (`+list-head`: 12 / 500, with the
 * group's name in the primary ink), then the group's rows. The groups are the three types of the «Автоматично завантажувати»
 * switches, «Моделі зображень», «Асистент» and «Додаткові моделі»; the head carries its type's switch at the right end, a `c-switch` with the
 * tooltip «Автоматично завантажувати» (it says whether the type loads by itself, never where: that is each row's place). On the PC a press
 * flips it (`flip`); on the phone it is a plain fact in words (`canFlip` false). A press answers with a toast and a row of the history
 * (`setAutoLoad`). A head has no action of its own (each row's buttons cover it) and no note: a part's idle
 * deadline is a line of its row's tooltip. The head takes focus by script like a row. The parent runs every act. A group with `mode` null (the two engines) has no switch and no word at its head, and its rows are the default slot's `li`s.
 */
const { items = [] } = defineProps<{
  title: string;
  /** The type's switch: true = it loads by itself when a job asks; null = the head carries nothing at its right (the engines' group). */
  mode: boolean | null;
  /** The switch flips (the PC); false = a plain fact (the phone, another device). */
  canFlip: boolean;
  items?: GroupItem[];
}>();
/** The switch's tooltip: what it switches. */
const SWITCH_TIP = computed(() => w().web.widgets.cTopBar.memory.autoLoad);
defineSlots<{ default?: () => unknown }>();
const switchBox = ref<HTMLElement | null>(null);
const emit = defineEmits<{
  flip: [];
  'row-act': [row: PartRow, act: MemoryButton['act']];
  'row-restart': [row: PartRow];
  'row-place': [row: PartRow, to: PlaceButton['chosen']];
  'row-link': [section: 'models' | 'llm'];
}>();
</script>

<template>
  <section class="c-memory-group" :data-testid="`group-${title}`">
    <header class="c-memory-group__head" tabindex="-1" data-memory-row>
      <span class="c-memory-group__title">{{ title }}</span>
      <span class="c-memory-group__fill" />
      <span v-if="canFlip && mode !== null" ref="switchBox" class="c-memory-group__switch">
        <c-switch
          :model-value="mode"
          :label="`${title}: ${SWITCH_TIP.toLowerCase()}`"
          data-testid="group-mode"
          @update:model-value="emit('flip')"
        />
        <c-tooltip :target="switchBox" :text="SWITCH_TIP" keep-on-press />
      </span>
      <span v-else-if="mode !== null" class="c-memory-group__fact" data-testid="group-mode">{{
        autoModeWord(mode)
      }}</span>
    </header>
    <ul class="c-memory-group__rows" role="list">
      <c-memory-part
        v-for="item in items"
        :key="item.row.key"
        :row="item.row"
        :tip="item.tip"
        @place="(to) => emit('row-place', item.row, to)"
        @act="(one) => emit('row-act', item.row, one)"
        @restart="emit('row-restart', item.row)"
        @link="(section) => emit('row-link', section)"
      />
      <slot />
    </ul>
  </section>
</template>

<style lang="sass" scoped>
.c-memory-group
  display: flex
  flex-direction: column

.c-memory-group__head
  display: flex
  align-items: center
  gap: space(2)
  height: var(--memory-head-h)
  +list-head
  padding: 0 space(1) 0 space(2)
  +squircle(sm)
  &:focus-visible
    +focus-ring(true)

.c-memory-group__title
  flex: 0 1 auto
  min-width: 0
  +tone(2)
  +truncate

.c-memory-group__fill
  flex: 1 1 0
  min-width: 0

// the type's auto-load switch at the head's right end: the switch on the PC, a plain fact in words on the phone; it stands one hairline lower, on the middle of the title's lowercase letters (their x-height, not the capitals, is what the eye centres on)
.c-memory-group__switch
  display: inline-flex
  flex: none
  position: relative
  top: size(hairline)

.c-memory-group__fact
  flex: none
  +text(label, 2)

.c-memory-group__rows
  display: flex
  flex-direction: column
  margin: 0
  padding: 0
  list-style: none
</style>
