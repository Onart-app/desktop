<script setup lang="ts">
import { computed, ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { CCellSelect, CSlider, CSwitch, CTooltip } from '../../../shared/ui/index.ts';

import type { MenuEntry } from '../../../shared/ui/index.ts';
import type { KnobValue, ModelKnobInfo } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * One control of a model's own knob, by the kind the graph's input has: a number is a slider (the track is the node's
 * bound cut to a range that reads well, a typed value may go to the bound; the notch is the graph's own value, which is also where the
 * reset goes when the user's `models.params` moved the default), a list of words a select cell with «за моделлю» on the graph's own and
 * «Як у моделі» as the way back, an on / off a switch row. It draws only the control: the row it stands in, and the profile page that
 * reuses it, give the cell its place. The engine's tooltip, when the input has one, is the control's tooltip and nothing else.
 */
const props = defineProps<{ knob: ModelKnobInfo; label: string; value: KnobValue }>();
const emit = defineEmits<{ set: [value: KnobValue] }>();

const root = ref<HTMLElement | null>(null);

/** A number knob's slider values as numbers: the value now, the knob's default and the graph's own value (the notch). */
const slider = computed(() => ({
  value: Number(props.value),
  default: Number(props.knob.default),
  notch: Number(props.knob.recommended),
}));

/** The menu row that returns a select to the knob's default. */
const RESET = 'reset';

const entries = computed<MenuEntry[]>(() => {
  const { knob } = props;
  if (knob.kind !== 'choice') {
    return [];
  }
  const choices: MenuEntry[] = knob.options.map((value) => ({
    value,
    label: value,
    ...(value === knob.recommended ? { meta: t().byModel } : {}),
  }));
  return props.value === knob.default
    ? choices
    : [
        ...choices,
        'sep',
        { value: RESET, label: t().asModel(knob.default), icon: 'revert', action: true },
      ];
});

function pick(value: string | readonly string[] | null): void {
  if (typeof value === 'string') {
    emit('set', value);
  }
}
</script>

<template>
  <div ref="root" class="c-knob-cell" :data-knob="knob.name">
    <c-slider
      v-if="knob.kind === 'number'"
      :model-value="slider.value"
      :label="label"
      :min="knob.track[0]"
      :max="knob.track[1]"
      :step="knob.step"
      :floor="knob.min"
      :limit="knob.max"
      :default-value="slider.default"
      :notch="slider.notch"
      @update:model-value="(next) => emit('set', next)"
    />
    <c-cell-select
      v-else-if="knob.kind === 'choice'"
      :label="label"
      :entries="entries"
      :model-value="String(value)"
      @update:model-value="pick"
      @action="emit('set', knob.default)"
    />
    <div v-else class="c-knob-cell__switch">
      <span class="c-knob-cell__label">{{ label }}</span>
      <c-switch
        :model-value="value === true"
        :label="label"
        @update:model-value="(next) => emit('set', next)"
      />
    </div>
    <c-tooltip v-if="knob.hint !== undefined" :target="root" :text="knob.hint" />
  </div>
</template>

<style lang="sass" scoped>
.c-knob-cell
  min-width: 0

// a switch is one line: the word on the left (the cell label's look), the switch at the right edge, at the height of a cell
.c-knob-cell__switch
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  min-height: size(cell-min-h)
  padding: 0 var(--scroll-pad-end, #{space(4)}) 0 space(4)

.c-knob-cell__label
  white-space: nowrap
  +text(label)
</style>
