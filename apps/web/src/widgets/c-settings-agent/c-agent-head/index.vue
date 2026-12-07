<script setup lang="ts">
import { CDivider } from '../../../shared/ui/index.ts';

/**
 * `<c-agent-head title="Журнал" description="Що агенти викликали і чим це скінчилося"><c-segmented … /></c-agent-head>` — the head of a
 * group of the «Агент» section, composed like a setting row's text: the title (the cell label's role) over one description line in the
 * tertiary tone, the group's one choice (the slot: the ways to connect, the log's filter) at the right, and a hairline under the head.
 * A window too narrow for both drops the choice under the text. The parent places it.
 */
defineProps<{
  title: string;
  /** One short line saying what the group is. */
  description: string;
}>();
</script>

<template>
  <div class="c-agent-head">
    <div class="c-agent-head__row">
      <div class="c-agent-head__text">
        <span class="c-agent-head__title">{{ title }}</span>
        <span class="c-agent-head__description">{{ description }}</span>
      </div>
      <div v-if="$slots.default" class="c-agent-head__control"><slot /></div>
    </div>
    <c-divider />
  </div>
</template>

<style lang="sass" scoped>
.c-agent-head__row
  display: flex
  flex-wrap: wrap
  align-items: center
  justify-content: space-between
  gap: space(2) space(3)
  min-height: size(cell-min-h)
  +page-padding

.c-agent-head__text
  display: flex
  flex: 1 1 size(agent-head-text-w)
  flex-direction: column
  gap: space(1)
  min-width: 0

.c-agent-head__title
  +text(label)

.c-agent-head__description
  +text(hint)

.c-agent-head__control
  display: flex
  flex: 0 1 auto
  min-width: 0
  max-width: 100%
  align-items: center
</style>
