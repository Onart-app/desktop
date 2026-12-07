<script setup lang="ts">
import { computed, ref } from 'vue';

import { authorLabel } from '../../../entities/frame/index.ts';
import { CDivider, CIcon, CTooltip } from '../../../shared/ui/index.ts';
import { clockTime, turnTime } from '../group-labels.ts';

import type { Author } from '@onart/contracts';

/**
 * `<c-gallery-byline :author :at />` — who wrote it and when, as the head of a group and an agent's note both say it:
 * the name (the terminal icon for an agent, the full author as the tooltip), a divider and the time (`turnTime`). It
 * takes the line's text size from the head it stands in; the parent places it. `clockOnly` drops the date from the time (a head under a day's heading).
 */
const props = defineProps<{
  author: Author;
  /** When it was made (ISO). */
  at: string;
  /** The time of day alone, `19:40`: the day's heading above already says the date. */
  clockOnly?: boolean;
}>();

const label = computed(() => authorLabel(props.author));
const who = ref<HTMLElement | null>(null);
</script>

<template>
  <span class="c-gallery-byline">
    <template v-if="label.name !== ''">
      <span ref="who" class="c-gallery-byline__who">
        <c-icon v-if="label.agent" class="c-gallery-byline__mark" name="terminal" />
        {{ label.name }}
        <c-tooltip :target="who" :text="label.hint" />
      </span>
      <c-divider variant="vertical" />
    </template>
    <span>{{ clockOnly === true ? clockTime(at) : turnTime(at) }}</span>
  </span>
</template>

<style lang="sass" scoped>
.c-gallery-byline
  display: inline-flex
  align-items: center
  gap: space(2)

.c-gallery-byline__who
  display: inline-flex
  align-items: center
  gap: space(1)
  +tone(1)

// the terminal at the text-icon size (16 px) inside the 18 px line, so it does not overhang it
.c-gallery-byline__mark
  width: size(icon-sm)
  height: size(icon-sm)
</style>
