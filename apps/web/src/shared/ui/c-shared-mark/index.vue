<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, ref } from 'vue';

import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';

/**
 * The shared mark (`c-shared-mark`, fed `holders`) — the one mark of a model file that other models need too: a small tag on the control fill, the link icon and the word «спільний».
 * Its tooltip names every model that holds the file («Також використовують: …»), never a count; a tap of a finger opens it (a phone has no hover). A file nobody else uses wears no mark:
 * the mark draws nothing for an empty `holders`. The model page's file rows and the rows of «Дисковий простір» both draw it; the parent places it after the name.
 * It keeps the pointer's hover, press and click to itself, so the row it sits in shows no second hint over it and a tap on the mark never ticks or presses the row.
 */
const props = defineProps<{
  /** The labels of the other models that need the file (the row's own model is not among them). */
  holders: readonly string[];
}>();

const el = ref<HTMLElement | null>(null);

const hint = computed(() =>
  props.holders.length === 0
    ? ''
    : w().web.shared.lib.hubWords.alsoUsedBy(props.holders.join(', ')),
);
</script>

<template>
  <span
    v-if="holders.length > 0"
    ref="el"
    class="c-shared-mark"
    role="img"
    :aria-label="hint"
    @click.stop
    @pointerover.stop
    @pointerdown.stop
  >
    <c-icon name="link" />
    {{ w().web.shared.lib.hubWords.sharedMark }}
    <c-tooltip :target="el" :text="hint" tap />
  </span>
</template>

<style lang="sass" scoped>
// the tag on the control fill (the look of the memory tag beside it): the link and the word, one line
.c-shared-mark
  display: inline-flex
  flex: none
  align-items: center
  gap: space(1)
  padding: space(0.5) space(2)
  background: var(--control)
  +squircle(sm)
  white-space: nowrap
  +tone(2, icon)
  +text(label, 3)
  :deep(.c-icon)
    width: size(icon-sm)
    height: size(icon-sm)
</style>
