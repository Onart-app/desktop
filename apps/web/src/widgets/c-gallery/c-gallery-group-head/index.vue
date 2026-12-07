<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref } from 'vue';

import { promptLines } from '../../../entities/frame/index.ts';
import { CDivider, CTooltip } from '../../../shared/ui/index.ts';
import CGalleryByline from '../c-gallery-byline/index.vue';
import { profileLabel, uploadLabel } from '../group-labels.ts';

import type { ImportSummary, TurnSummary } from '@onart/contracts';

/** The gallery's words, read while drawing. */
const t = () => w().web.widgets.cGallery;

/**
 * `<c-gallery-group-head :head :width />` — the head of a group of «Групувати за запитом»: who asked
 * (the terminal icon for an agent such as «Агент»), when, the profile with the number of frames, and the prompt.
 * The prompt is cut at 1 or 2 lines by the gallery's `width` (`promptLines`); the gallery draws a head at a fixed
 * height so it can skip the ones off screen. The full prompt is the tooltip. The head of an upload (`head.kind` is
 * `import`) reads «<author> | <time> | Завантажено, N кадрів» and has no prompt line. The parent places it.
 */
const props = defineProps<{
  /** The request or the upload the group came from. */
  head: TurnSummary | ImportSummary;
  /** The gallery's content width in px, to cut the prompt. */
  width: number;
  /** The head stands under a day's heading: its time is the time of day alone. */
  clockOnly?: boolean;
}>();

const turn = computed(() => (props.head.kind === 'generate' ? props.head : undefined));
const upload = computed(() => (props.head.kind === 'import' ? props.head : undefined));
const lines = computed(() =>
  turn.value === undefined ? 0 : promptLines(turn.value.prompt, props.width),
);
const prompt = ref<HTMLElement | null>(null);
</script>

<template>
  <header class="c-gallery-group-head" :style="{ '--head-lines': lines }">
    <div class="c-gallery-group-head__meta">
      <c-gallery-byline
        :author="head.author"
        :at="head.createdAt"
        :clock-only="clockOnly === true"
      />
      <c-divider variant="vertical" />
      <span v-if="upload">{{ uploadLabel(upload.count) }}</span>
      <span v-else-if="turn">{{ profileLabel(turn.profile, turn.count) }}</span>
    </div>
    <p v-if="turn" ref="prompt" class="c-gallery-group-head__prompt">
      {{ turn.prompt || t().groupHead.noPrompt }}
      <c-tooltip :target="prompt" :text="turn.prompt" />
    </p>
  </header>
</template>

<style lang="sass" scoped>
.c-gallery-group-head
  display: flex
  flex-direction: column
  gap: space(1)
  min-width: 0
  padding: 0 space(.5)

.c-gallery-group-head__meta
  display: flex
  align-items: center
  gap: space(2)
  min-width: 0
  height: lh(1)
  white-space: nowrap
  +text(label)

.c-gallery-group-head__prompt
  +text(value)
  overflow-wrap: anywhere
  +line-clamp(2)
  -webkit-line-clamp: var(--head-lines)
</style>
