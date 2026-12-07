<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../i18n/index.ts';
import CHubWord from '../../c-hub-word/index.vue';
import CIcon from '../../icons/c-icon/index.vue';

import type { CatalogStats } from '../catalog-card-types.ts';

/**
 * `<c-catalog-stats :stats test-prefix="llm" />` — how popular a model is on its card and its page: the likes and the downloads (an icon and a figure, tabular; the downloads wear the flame of the «Популярні» sort, never the arrow of the
 * download button), each as wide as its content, 12 px apart; a key that is absent or `null` takes no room. The two are one group (`__counts`), so a narrow card can lay them under the name (the root is then
 * `display: contents`). Test ids: `<test-prefix>-stats` (the group), `-likes`, `-downloads`. The card and the model's page place it.
 */
const props = defineProps<{ stats: CatalogStats; testPrefix: string }>();

/** The counters that have a figure, in the order the card draws them, with their words in the language now. */
const counters = computed(() =>
  [
    {
      key: 'likes',
      icon: 'likes' as const,
      word: props.stats.likes,
      hint: w().web.shared.ui.catalogStats.likes,
    },
    {
      key: 'downloads',
      icon: 'popular' as const,
      word: props.stats.downloads,
      hint: w().web.entities.workspace.look.icons.download,
    },
  ].filter((counter) => (counter.word ?? null) !== null),
);
</script>

<template>
  <div class="c-catalog-stats" :data-testid="`${testPrefix}-stats`">
    <div v-if="counters.length > 0" class="c-catalog-stats__counts">
      <span
        v-for="counter in counters"
        :key="counter.key"
        class="c-catalog-stats__stat"
        :data-testid="`${testPrefix}-${counter.key}`"
      >
        <c-icon class="c-catalog-stats__icon" :name="counter.icon" />
        <c-hub-word :word="counter.word ?? ''" :hint="counter.hint" />
      </span>
    </div>
  </div>
</template>

<style lang="sass" scoped>
// every mark is as wide as its content; one gap between them, whatever the row holds
.c-catalog-stats
  display: flex
  align-items: center
  gap: space(3)

.c-catalog-stats__counts
  display: flex
  align-items: center
  gap: space(3)

.c-catalog-stats__stat
  display: inline-flex
  align-items: center
  gap: space(1)
  font-variant-numeric: tabular-nums
  +text(label, 2)
  white-space: nowrap

.c-catalog-stats__icon
  width: size(icon-sm)
  height: size(icon-sm)
  +tone(2, icon)
</style>
