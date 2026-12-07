<script setup lang="ts">
import { w } from '../../shared/i18n/index.ts';
import { useQuery } from '@tanstack/vue-query';
import { computed, nextTick, ref } from 'vue';

import { CLocalTypeHead } from '../../entities/local-models/index.ts';
import { useLoraDownloadsStore, useLoraHubView } from '../../entities/lora/index.ts';
import { useModelDelete } from '../../features/model-delete/index.ts';
import { useSectionEscape } from '../../features/settings-nav/index.ts';
import { useStudioApi } from '../../shared/api/index.ts';
import { useModelsDoor } from '../../entities/settings/index.ts';
import { isFreeEscape, isLoopbackHost, useSettingsLayer } from '../../shared/lib/index.ts';
import { CEmptyState, CSettingsGate } from '../../shared/ui/index.ts';
import CLoraCatalog from './c-lora-catalog/index.vue';
import CLoraHubDetail from './c-lora-hub-detail/index.vue';
import { useLoraActions } from './use-lora-actions.ts';

import type { HubRepo } from '@onart/contracts';

/**
 * The «LoRA» section of the settings modal, built like «Моделі зображень»: no tabs, **the list** (`c-lora-catalog`: the shared catalog head — search, sort,
 * filters, the toggle «Лише встановлені» —, the status line and one card per LoRA, those of the hub and the files of the user's own the hub does not know; the studio sorts, filters, narrows
 * and cuts it in pages of 50: the next page comes as the end of the list nears the view) or **the LoRA's page** (`c-lora-hub-detail`, in place of the list: ← or Esc comes back, Esc is heard on the window and
 * stops here so the modal stays open; focus returns to the card): the card, the status row with «Відкрити теку» (PC only; the folder downloads land in), the trigger words to edit, the files. The list is
 * about one model, the first that declares `supports.loraHub` unless the parameters panel's «Знайти LoRA» chose another (`useLoraHubView.model`); with no such model the section says «LoRA немає». The form follows the
 * device, not the width: another device than this PC reads the same and downloads nothing. The view state (model, sort, filters, the toggle, search, open page) lives in `useLoraHubView`, so the parameters
 * panel can aim the section; the page places this and draws the title. While a picture viewer shows in the page's layer (`useSettingsLayer`) Esc is the viewer's and this section lets it pass.
 * Test ids: `settings-loras` (the root, with `data-detail`).
 */
const t = () => w().web.widgets.cSettingsLoras;
const { orpc } = useStudioApi();
const models = useQuery(orpc.models.list.queryOptions());
const view = useLoraHubView();
const downloads = useLoraDownloadsStore();
// the form follows the device, not the width: the folder is the PC's, downloads and deletes follow the right «Моделі» (`door`)
const phone = !isLoopbackHost(window.location.hostname);
const door = useModelsDoor();

const hubModels = computed(() =>
  (models.data.value ?? []).filter((m) => m.supports.loraHub === true),
);
/** The model the list is about: the chosen one if it has a hub, else the first that does. */
const modelId = computed(
  () => hubModels.value.find((m) => m.id === view.model)?.id ?? hubModels.value[0]?.id,
);

const actions = useLoraActions(() => modelId.value);
useModelDelete({ section: true });

// ---- the detail: Esc and ← come back to the list, focus returns to the row ----
const root = ref<HTMLElement | null>(null);
function openDetail(repo: string, local: HubRepo | null): void {
  view.openLocal = local;
  view.openRepo = repo;
}
async function closeDetail(): Promise<void> {
  const repo = view.openRepo;
  view.openRepo = null;
  view.openLocal = null;
  await nextTick();
  if (repo !== null) {
    root.value?.querySelector<HTMLElement>(`[data-lora-row="${CSS.escape(repo)}"]`)?.focus();
  }
}

/**
 * Esc in the open page goes back to the list and stops there, so the modal stays open (`useSectionEscape`: the window's capture listener and the window's guard for focus outside the box, the root's
 * `@keydown.esc` for focus inside, after the words field has had its own Esc). A picture viewer in the page's layer holds Esc first: the order is viewer, page, window.
 */
const detailOpen = computed(() => view.openRepo !== null);
// a picture viewer in the page's layer holds Esc before the page does: the order is viewer, page, window
const layer = useSettingsLayer();
function escapeDetail(event: KeyboardEvent): boolean {
  if (!layer.open.value && detailOpen.value && isFreeEscape(event)) {
    event.preventDefault();
    void closeDetail();
    return true;
  }
  return false;
}
const { onBoxEscape } = useSectionEscape(root, escapeDetail);
</script>

<template>
  <c-settings-gate
    :pending="models.isPending.value"
    :failed="models.isError.value && models.data.value === undefined"
  >
    <template #head><c-local-type-head /></template>
    <div
      ref="root"
      class="c-settings-loras"
      :data-detail="view.openRepo ?? ''"
      data-testid="settings-loras"
      @keydown.esc="onBoxEscape"
    >
      <c-local-type-head v-if="modelId === undefined" />
      <c-empty-state
        v-if="modelId === undefined"
        icon="lora"
        :text="t().noLoras"
        data-testid="lora-empty"
      />

      <c-lora-hub-detail
        v-else-if="view.openRepo !== null"
        :model="modelId"
        :repo="view.openRepo"
        :local="view.openLocal"
        :failures="downloads.failures"
        :phone="phone"
        :door="door"
        :refusal="actions.refusal.value"
        :busy="actions.sending.value"
        @back="() => void closeDetail()"
        @download="(repo, path) => void actions.download(repo, path)"
        @cancel="(repo, path) => void actions.cancel(repo, path)"
        @folder="() => void actions.openFolder()"
        @save="(name, words) => void actions.setWords(name, words)"
      />

      <c-lora-catalog
        v-else
        :model="modelId"
        :phone="phone"
        :door="door"
        :refusal="actions.refusal.value"
        @open="openDetail"
        @download="(repo, path) => void actions.download(repo, path)"
        @cancel="(repo, path) => void actions.cancel(repo, path)"
        @folder="() => void actions.openFolder()"
      />
    </div>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
.c-settings-loras
  display: flex
  flex-direction: column
  min-height: 100%
</style>
