<script setup lang="ts">
import { f } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import { kindName } from '../storage-view.ts';

import type { KindShare } from '../storage-view.ts';

/**
 * `<c-storage-bar :shares :legend="4" />` — Onart's bytes as one bar split by kind and the legend of the kinds under it («Генерація зображень 52,2GB»): the head of the section and
 * the top bar's disk window draw it. A kind keeps one tone everywhere (a step of the text ink, bright for the largest kinds of files to dim for the caches), so the bar and the legend
 * agree in both themes. `legend` limits the legend to the largest kinds (the window is small); the bar always holds every kind. Nothing is drawn while no kind takes bytes. The parent places it.
 */
const props = defineProps<{
  shares: readonly KindShare[];
  /** How many of the largest kinds the legend names; all by default. */
  legend?: number | undefined;
}>();

const named = computed(() =>
  [...props.shares].sort((a, b) => b.bytes - a.bytes).slice(0, props.legend ?? props.shares.length),
);
</script>

<template>
  <div v-if="shares.length > 0" class="c-storage-bar" data-testid="storage-bar">
    <span class="c-storage-bar__track" role="img" aria-hidden="true">
      <span class="c-storage-bar__fill">
        <span
          v-for="one in shares"
          :key="one.kind"
          class="c-storage-bar__seg"
          :class="`c-storage-bar__kind_${one.kind}`"
          :style="{ '--share': String(one.share) }"
        />
      </span>
    </span>
    <ul class="c-storage-bar__legend" role="list">
      <li v-for="one in named" :key="one.kind" class="c-storage-bar__item">
        <i class="c-storage-bar__swatch" :class="`c-storage-bar__kind_${one.kind}`" />
        <span class="c-storage-bar__name">{{ kindName(one.kind) }} {{ f().gb(one.bytes) }}</span>
      </li>
    </ul>
  </div>
</template>

<style lang="sass" scoped>
.c-storage-bar
  display: flex
  flex-direction: column
  // the track stands a step under its own legend, which keeps the two bars (the parent's gap) parted from each other
  gap: space(1)

.c-storage-bar__track
  display: block
  height: space(3)
  padding: space(.5)
  border-radius: radius(xs)
  +track

.c-storage-bar__fill
  display: flex
  gap: space(.5)
  height: 100%
  overflow: hidden
  border-radius: radius(xs)

.c-storage-bar__seg
  display: block
  flex-basis: 0
  flex-grow: var(--share)
  flex-shrink: 1
  height: 100%

// the kinds' tones are kind-tone() (the ink of the text stepped down from the models to the caches): one owner, so the bar and the legend never disagree
.c-storage-bar__seg,
.c-storage-bar__swatch
  background: text-ink(1)

.c-storage-bar__kind_diffusion
  opacity: kind-tone(diffusion)

.c-storage-bar__kind_lora
  opacity: kind-tone(lora)

.c-storage-bar__kind_llm
  opacity: kind-tone(llm)

.c-storage-bar__kind_helper
  opacity: kind-tone(helper)

.c-storage-bar__kind_engine
  opacity: kind-tone(engine)

.c-storage-bar__kind_project
  opacity: kind-tone(project)

.c-storage-bar__kind_cache
  opacity: kind-tone(cache)

.c-storage-bar__kind_trash
  opacity: kind-tone(trash)

.c-storage-bar__legend
  display: flex
  flex-wrap: wrap
  gap: space(1) space(4)
  margin: 0
  padding: 0
  list-style: none

.c-storage-bar__item
  display: inline-flex
  align-items: center
  gap: space(2)
  min-width: 0
  +text(hint, 2)

.c-storage-bar__swatch
  display: block
  flex: none
  width: space(2)
  height: space(2)
  border-radius: radius(xs)

.c-storage-bar__name
  min-width: 0
  +truncate
</style>
