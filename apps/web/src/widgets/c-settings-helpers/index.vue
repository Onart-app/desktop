<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

import { useHelperView } from '../../entities/helpers/index.ts';
import { CLocalTypeHead } from '../../entities/local-models/index.ts';
import { useModelsDoor, useSettings } from '../../entities/settings/index.ts';
import { useModelDelete } from '../../features/model-delete/index.ts';
import { useSectionEscape } from '../../features/settings-nav/index.ts';
import { isFreeEscape, isLoopbackHost, useSettingsLayer } from '../../shared/lib/index.ts';
import { CSettingsGate } from '../../shared/ui/index.ts';
import CHelperCatalog from './c-helper-catalog/index.vue';
import CHelperDetail from './c-helper-detail/index.vue';
import { useHelperDownloads } from './use-helper-downloads.ts';

/**
 * The «Допоміжні моделі» section of the settings modal (the upscalers, the cut-outs and the preview decoders the studio runs beside its main models): **the catalog** and nothing else, on the catalogs' one kit (`c-helper-catalog`: head, status line, the cards with a head per kind) or **a page** in
 * place of it (`c-helper-detail`: ← or Esc comes back, focus returns to the card). The models are chosen in «Локальний рушій» (`c-settings-helper-picks`); cards never pick and never say «Активна». The view follows `settings.changed` and the `helpers.*` events. The form
 * follows the device, not the width: another device than this PC reads, and downloads and deletes while its right «Моделі» is on. The preview decoders show as a kind of the catalog. Esc: a picture viewer in the page's layer
 * first, then the open page, then the window. Test ids: `settings-helpers` (the root, with `data-card`: the open page's row id).
 */
const settings = useSettings();
const view = useHelperView();
// the form follows the device, not the width: the folder is the PC's, downloads and deletes follow the right «Моделі» (`door`)
const phone = !isLoopbackHost(window.location.hostname);
const door = useModelsDoor();
const fetches = useHelperDownloads();
useModelDelete({ section: true });

const root = ref<HTMLElement | null>(null);
const gateFailed = computed(() => settings.isError.value && settings.data.value === undefined);
async function closeCard(): Promise<void> {
  const id = view.card;
  view.card = null;
  await nextTick();
  if (id !== null) {
    root.value?.querySelector<HTMLElement>(`[data-helper-row="${CSS.escape(id)}"]`)?.focus();
  }
}

// ---- Esc: a viewer in the page's layer, then the page, then the window ----
const layer = useSettingsLayer();

/** Closes the open page on a free Esc; the viewer holds Esc before the page does. */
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
  <c-settings-gate :pending="settings.isPending.value" :failed="gateFailed">
    <template #head><c-local-type-head /></template>
    <div
      ref="root"
      class="c-settings-helpers"
      :data-card="view.card ?? ''"
      data-testid="settings-helpers"
      @keydown.esc="onBoxEscape"
    >
      <c-helper-detail
        v-if="view.card !== null"
        :id="view.card"
        :phone="phone"
        :door="door"
        :refusal="fetches.refusal.value"
        :busy="fetches.sending.value"
        @back="() => void closeCard()"
        @download="(id) => void fetches.download(id)"
        @cancel="(id) => void fetches.cancel(id)"
        @folder="(kind) => void fetches.openFolder(kind)"
      />
      <template v-else>
        <c-helper-catalog
          :phone="phone"
          :door="door"
          :refusal="fetches.refusal.value"
          @open="(id) => (view.card = id)"
          @download="(id) => void fetches.download(id)"
          @cancel="(id) => void fetches.cancel(id)"
          @folder="(kind) => void fetches.openFolder(kind)"
        />
      </template>
    </div>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
.c-settings-helpers
  display: flex
  flex-direction: column
  min-height: 100%
</style>
