<script setup lang="ts">
import { computed, ref } from 'vue';

import { ANY_PROVIDER } from '../../lib/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CMenu from '../c-menu/index.vue';

import type { MenuEntry } from '../c-menu/menu-model.ts';
import type { BrandMark } from '../c-provider-logo/brand-mark.ts';
import type { Provider } from '@onart/contracts';

/**
 * `<c-source-choice :choices="…" :chosen="provider" :all="{ label, meta, stack }" label="Джерело: усі" @pick />` — the choice of a source, in one form wherever a source is chosen (the head of a catalog: the host its files come from; «Агент»: the tool to connect): an icon
 * button showing the chosen source's logo, or for «Усі» the stack of the logos of the sources that have rows (`c-provider-stack`; the globe where none has), that opens the shared `c-menu` of its choices, each with its logo, its name and
 * its `meta` (a count), the chosen one on the control fill. `all` is the «Усі» row, first in the menu (the catalogs have it, the agent picker has none: one tool is connected at a time). A pick is `pick`
 * with the choice's `value`, «Усі» `any`. Attributes (the placing class, the test id) land on the button; the menu is the button's own.
 */
defineOptions({ inheritAttrs: false });
/** One source of the menu: what a pick reports, its name, its logo and a count. */
interface Choice {
  value: string;
  label: string;
  mark: BrandMark;
  meta?: string | undefined;
}

const props = defineProps<{
  /** The choices in order; `'sep'` is a separator between two of them. */
  choices: readonly (Choice | 'sep')[];
  /** The chosen choice's `value`; none: «Усі». */
  chosen?: string | undefined;
  /** The «Усі» row: its name, its meta and the sources it includes; left out, the menu has no such row. */
  all?: { label: string; meta?: string | undefined; stack: readonly Provider[] } | undefined;
  /** The button's name and tooltip. */
  label: string;
}>();
const emit = defineEmits<{
  /** A choice was picked: its `value`, or `any` for «Усі». */
  pick: [value: string];
}>();

const button = ref<{ $el: HTMLElement } | null>(null);
const anchor = computed(() => button.value?.$el ?? null);
const open = ref(false);
const picked = computed(() =>
  props.choices.find((one): one is Choice => one !== 'sep' && one.value === props.chosen),
);
/** What «Усі» wears: the stack of the sources that have rows, the globe where none has. */
const stack = computed(() =>
  props.all !== undefined && props.all.stack.length > 0 ? props.all.stack : undefined,
);
const entries = computed<readonly MenuEntry[]>(() => [
  ...(props.all === undefined
    ? []
    : [
        {
          value: ANY_PROVIDER,
          label: props.all.label,
          ...(stack.value === undefined
            ? { icon: 'network' as const }
            : { providers: stack.value }),
          ...(props.all.meta === undefined ? {} : { meta: props.all.meta }),
        },
      ]),
  ...props.choices.map((one) =>
    one === 'sep'
      ? one
      : {
          value: one.value,
          label: one.label,
          provider: one.mark,
          ...(one.meta === undefined ? {} : { meta: one.meta }),
        },
  ),
]);
</script>

<template>
  <c-icon-button
    v-bind="$attrs"
    ref="button"
    icon="network"
    :provider="picked?.mark"
    :providers="picked === undefined ? stack : undefined"
    :label="label"
    :pressed="open"
    aria-haspopup="menu"
    :aria-expanded="open"
    @click="open = !open"
  />
  <c-menu
    v-model:open="open"
    :model-value="picked?.value ?? ANY_PROVIDER"
    :anchor="anchor"
    :entries="entries"
    align="start"
    @update:model-value="(value) => typeof value === 'string' && emit('pick', value)"
  />
</template>
