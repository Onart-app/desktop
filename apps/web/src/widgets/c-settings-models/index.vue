<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

import { useDiffusionView } from '../../entities/diffusion/index.ts';
import { useModelDelete } from '../../features/model-delete/index.ts';
import { useSectionEscape } from '../../features/settings-nav/index.ts';
import { useModelsDoor } from '../../entities/settings/index.ts';
import { isFreeEscape, isLoopbackHost, useSettingsLayer } from '../../shared/lib/index.ts';
import CDiffusionCard from './c-diffusion-card/index.vue';
import CDiffusionCatalog from './c-diffusion-catalog/index.vue';

/**
 * The «Моделі зображень» section of the settings modal (the route id stays `models`): the diffusion models of the
 * studio, a catalog like «LoRA» and «Асистент», with no tabs: **the list** (`c-diffusion-catalog`: the shared catalog head — search, sort, filters with «Памʼять», and the
 * «Лише встановлені» toggle —, the status line and one card per model marked by how it fits this PC, a download in the card's slot; a card opens the model's page) or
 * **the model's page** (`c-diffusion-card`, in place of the list: ← or Esc comes back; the status row installs, its «Параметри» section tunes a model that is whole on disk). The view state lives in `useDiffusionView` (sort, search, filters, the toggle, card), so it outlives a visit to
 * the page; the form follows the device, not the width: another device than this PC reads, and downloads and deletes while its right «Моделі» is on. Esc: a picture viewer in the page's layer first,
 * then the open card (heard on the window in the capture phase when focus is outside the section, and at the section's root, after the fields'
 * own Esc, when it is inside), then the window. Test ids: `settings-models` (the root, with `data-card`).
 */
const view = useDiffusionView();
useModelDelete({ section: true });
// the form follows the device, not the width: the folder is the PC's, downloads and deletes follow the right «Моделі» (`door`)
const phone = !isLoopbackHost(window.location.hostname);
const door = useModelsDoor();

const root = ref<HTMLElement | null>(null);
const card = computed(() => view.card);

/** Returns focus to the row or the group the card was opened from. */
async function closeCard(): Promise<void> {
  const id = view.card?.id;
  view.card = null;
  await nextTick();
  if (id !== undefined) {
    root.value
      ?.querySelector<HTMLElement>(
        `[data-diffusion-row="${CSS.escape(id)}"], [data-model-group="${CSS.escape(id)}"]`,
      )
      ?.focus();
  }
}

/** Opens a model's page; a Hugging Face repo's page is opened by its repo too, so it opens without the search that listed it. */
function openCard(id: string, repo?: string): void {
  view.card = repo === undefined ? { id } : { id, repo };
}

// ---- Esc: a viewer in the page's layer, then the card, then the window ----
const layer = useSettingsLayer();

/** Steps back on a free Esc: from the page to the list; the viewer holds Esc before it. */
function escapeCard(event: KeyboardEvent): boolean {
  if (!layer.open.value && view.card !== null && isFreeEscape(event)) {
    event.preventDefault();
    void closeCard();
    return true;
  }
  return false;
}

const { onBoxEscape } = useSectionEscape(root, escapeCard);
</script>

<template>
  <div
    ref="root"
    class="c-settings-models"
    :data-card="card?.id ?? ''"
    data-testid="settings-models"
    @keydown.esc="onBoxEscape"
  >
    <c-diffusion-card
      v-if="card !== null"
      :id="card.id"
      :repo="card.repo"
      :phone="phone"
      :door="door"
      @back="() => void closeCard()"
    />
    <c-diffusion-catalog v-else :phone="phone" :door="door" @open="openCard" />
  </div>
</template>

<style lang="sass" scoped>
.c-settings-models
  display: flex
  flex-direction: column
  min-height: 100%
</style>
