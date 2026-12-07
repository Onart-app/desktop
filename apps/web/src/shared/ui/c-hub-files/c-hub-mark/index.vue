<script setup lang="ts">
import { ref } from 'vue';

import CTooltip from '../../c-tooltip/index.vue';
import CIcon from '../../icons/c-icon/index.vue';

import type { MarkTone } from '../../c-catalog-card/catalog-card-types.ts';
import type { IconName } from '../../icons/registry.ts';

/**
 * `<c-hub-mark icon="hand" :label="row.label" tone="warn" />` — a mark that says what it means: the icon, read as an image by its `label`, with the
 * same words on hover (the studio's pick, a file placed by hand, how a model runs here). `tone` colours it by how serious it is (`ok`, `warn`, `bad`, `quiet`); without one it keeps the
 * tone of its surroundings. Its class and test id come from the parent. A default slot is a card the hover shows in place of the words (`label` stays the accessible name and the tooltip's summary).
 */
defineProps<{ icon: IconName; label: string; tone?: MarkTone | undefined }>();

const el = ref<HTMLElement | null>(null);
</script>

<template>
  <span
    ref="el"
    class="c-hub-mark"
    :class="tone && `c-hub-mark_${tone}`"
    role="img"
    :aria-label="label"
  >
    <c-icon :name="icon" />
    <c-tooltip v-if="$slots.default" :target="el" :text="label" card><slot /></c-tooltip>
    <c-tooltip v-else :target="el" :text="label" />
  </span>
</template>

<style lang="sass" scoped>
// the signals colour the icon, never a text: green fits, orange has a cost, red fails; a quiet one is a note
.c-hub-mark.c-hub-mark_ok
  color: signal(success)

.c-hub-mark.c-hub-mark_warn
  color: signal(warning)

.c-hub-mark.c-hub-mark_bad
  color: signal(danger)

.c-hub-mark.c-hub-mark_quiet
  +tone(3, icon)
</style>
