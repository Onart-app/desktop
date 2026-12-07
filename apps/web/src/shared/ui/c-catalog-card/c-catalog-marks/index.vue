<script setup lang="ts">
import CFitMark from '../../c-fit-mark/index.vue';
import CHubMark from '../../c-hub-files/c-hub-mark/index.vue';

import type { HeadMark } from '../catalog-card-types.ts';

/**
 * `<c-catalog-marks :marks test-prefix="llm" />` — the marks beside a model's name on its card and on its page: the studio's crown, how the model runs here, its reasons and 18+, each an 18 px icon with its tooltip (a fit mark that knows its numbers shows the card of two bars: `HeadMark.fit`)
 * (never a word), 4 px apart, in the order given. Test ids: `<test-prefix>-mark` (one per mark, `data-mark` its icon). The card and the page place it.
 */
defineProps<{ marks: readonly HeadMark[]; testPrefix: string }>();
</script>

<template>
  <span v-if="marks.length > 0" class="c-catalog-marks">
    <template v-for="mark in marks" :key="mark.icon">
      <c-fit-mark
        v-if="mark.fit !== undefined"
        class="c-catalog-marks__mark"
        size="mark"
        :tone="mark.fit.tier"
        :hint="mark.label"
        :card="mark.fit"
        :data-mark="mark.icon"
        :data-testid="`${testPrefix}-mark`"
      />
      <c-hub-mark
        v-else
        class="c-catalog-marks__mark"
        :icon="mark.icon"
        :label="mark.label"
        :tone="mark.tone"
        :data-mark="mark.icon"
        :data-testid="`${testPrefix}-mark`"
      />
    </template>
  </span>
</template>

<style lang="sass" scoped>
.c-catalog-marks
  display: inline-flex
  flex: none
  align-items: center
  gap: space(1)

.c-catalog-marks__mark
  display: inline-flex
  +tone(1, icon)
  :deep(.c-icon)
    width: size(icon-mark)
    height: size(icon-mark)
</style>
