<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';

import {
  checkText,
  statusLine,
  useHelper,
  useLlmDownloadsStore,
  useLlmView,
  useServerCheck,
} from '../../entities/llm/index.ts';
import { helperNoRoomReason, useMemoryReadingStore } from '../../entities/memory/index.ts';
import { useModelDelete } from '../../features/model-delete/index.ts';
import { useSectionEscape } from '../../features/settings-nav/index.ts';
import { useModelsDoor, useRemoteRights } from '../../entities/settings/index.ts';
import { isFreeEscape, isLoopbackHost, useSettingsLayer } from '../../shared/lib/index.ts';
import { CLocalTypeHead } from '../../entities/local-models/index.ts';
import { CSettingsGate } from '../../shared/ui/index.ts';
import CLlmCard from './c-llm-card/index.vue';
import CLlmCatalog from './c-llm-catalog/index.vue';
import CLlmHubDetail from './c-llm-hub-detail/index.vue';
import { useLlmActions } from './use-llm-actions.ts';
import { useLlmDownloads } from './use-llm-downloads.ts';

/**
 * The «Асистент» section of the settings modal, built like «Моделі зображень»: no tabs, **the list** (`c-llm-catalog`: the shared catalog
 * head — search, sort, filters, the toggle «Лише встановлені» —, the status line and one card per model; a card says only that its model is downloaded, the helper's model is chosen in the parameters panel's «Асистент» cell; with the toggle the list ends with the models the hub does not
 * list) or **a page** in place of the list (← or Esc comes back, focus returns to the card): the model's (`c-llm-hub-detail`: the card, the status row with «Видалити», the quants, «Параметри») or a file placed by hand (`c-llm-card`, its «Налаштувати» opens the parameters); the other server is set in «Хмарні моделі». Every
 * change is one `settings.set`; the view follows `settings.changed` and the `llm.*` events. The form follows the device, not the width: another device than this PC reads and downloads and restarts
 * nothing. The view state (sort, search, filters, the toggle, the wide search, the open page) lives in `useLlmView`. Esc: a picture viewer in the page's layer first, then the open page (heard on the window
 * in the capture phase when focus is outside the section, and at the section's root, after the fields' own Esc, when it is inside), then the window. «Видалити» ends the status row of a
 * model's page, swaps a quant's check in its «Файли» row and closes the context menu of a card of a model on this PC (last, red; PC only); deleting the helper's quant moves the choice to what stays (the trash and the toast say so); what stayed
 * because another model needs it is said once in the status line.
 * Test ids: `settings-llm` (the root, with `data-card`: the open page's repo, or installed id).
 */
const { settings, installed, server, saved, source, activeId, quants, models, commit } =
  useHelper();
const view = useLlmView();
const downloads = useLlmDownloadsStore();
// the form follows the device, not the width: the folder is the PC's, downloads and deletes follow the right «Моделі» (`door`), the restart «Рушій», the values «Налаштування»
const phone = !isLoopbackHost(window.location.hostname);
const door = useModelsDoor();
const rights = useRemoteRights();

const actions = useLlmActions(commit);
const fetches = useLlmDownloads();
useModelDelete({ section: true });
/** The installed id the helper runs while it is the studio's own: deleting its model's last quant leaves the assistant with none. */
const helperId = computed(() => (source.value === 'studio' ? activeId.value : undefined));

/** Neither the settings nor the models could be read: the studio does not answer. */
const gateFailed = computed(
  () =>
    (settings.isError.value && settings.data.value === undefined) ||
    (installed.isError.value && installed.data.value === undefined),
);

// ---- the connection check of the other server (its settings are in «Хмарні моделі»): asked while the catalog shows, so the status line says whether the server answers ----
const { line, checking } = useServerCheck({ saved, commit });

const memoryReading = useMemoryReadingStore();
/** The memory has no room to start the helper where its group takes it: «Спробувати знову» is refused with the reason, not pressed to fail. */
const restartOff = computed(
  () => rights.door('engine').reason ?? helperNoRoomReason(memoryReading.reading),
);

/** The helper's failure for the catalog's status line («Не запустилася | Не вистачає VRAM», «Інший сервер | Немає зʼєднання»); nothing while it goes well. */
const helperLine = computed(() =>
  statusLine({
    source: source.value,
    server: server.data.value,
    external: { text: checkText(line.value), off: line.value.kind === 'off' && !checking.value },
  }),
);

// ---- the pages ----
/** The open page's id for the tests and the agent: a repo, an installed id or `@external`, '' with none. */
const cardAttr = computed(() => {
  const card = view.card;
  return card === null ? '' : card.kind === 'repo' ? card.repo : card.id;
});
const root = ref<HTMLElement | null>(null);
const repoCard = computed(() => (view.card?.kind === 'repo' ? view.card.repo : null));
const modelCard = computed(() => {
  const card = view.card;
  if (card?.kind !== 'model') {
    return null;
  }
  const model = models.value.find((one) => one.id === card.id);
  return model === undefined ? null : { model, tab: card.tab };
});
/** The id the open model page is about ('' with none): what its changes are made to. */
const cardModelId = computed(() => modelCard.value?.model.id ?? '');
const cardOpen = computed(() => repoCard.value !== null || modelCard.value !== null);

async function closeCard(): Promise<void> {
  const card = view.card;
  view.card = null;
  await nextTick();
  const id = card?.kind === 'repo' ? card.repo : card?.id;
  if (id !== undefined) {
    root.value?.querySelector<HTMLElement>(`[data-llm-row="${CSS.escape(id)}"]`)?.focus();
  }
}

/** ← and a free Esc on a hand-placed file's page leave its parameters first, with the focus on «Налаштувати», then the page (as on every model page). */
function backFromCard(): void {
  const card = view.card;
  if (card?.kind === 'model' && card.tab === 'params') {
    view.card = { ...card, tab: 'overview' };
    void nextTick(() =>
      root.value?.querySelector<HTMLElement>('[data-testid="llm-configure"]')?.focus(),
    );
  } else {
    void closeCard();
  }
}

/** A card opens its page: a repo's, or that of a model the hub does not list or of «Інший сервер». */
function openCard(id: string, kind: 'repo' | 'model'): void {
  view.card = kind === 'repo' ? { kind, repo: id } : { kind, id, tab: 'overview' };
}

/** A card's «Параметри» opens its page: a repo's opens on its settings sub-page, a file placed by hand opens on its tab. */
function openTune(id: string): void {
  view.card = models.value.some((model) => model.id === id)
    ? { kind: 'model', id, tab: 'params' }
    : { kind: 'repo', repo: id, tune: true };
}

// ---- Esc: a viewer in the page's layer, then the page, then the window ----
const layer = useSettingsLayer();

/** Closes the open page on a free Esc; the viewer holds Esc before the page does. */
function escapeCard(event: KeyboardEvent): boolean {
  if (!layer.open.value && cardOpen.value && isFreeEscape(event)) {
    event.preventDefault();
    backFromCard();
    return true;
  }
  return false;
}

const { onBoxEscape } = useSectionEscape(root, escapeCard);
</script>

<template>
  <c-settings-gate
    :pending="settings.isPending.value || installed.isPending.value"
    :failed="gateFailed"
  >
    <template #head><c-local-type-head /></template>
    <div
      ref="root"
      class="c-settings-llm"
      :data-card="cardAttr"
      data-testid="settings-llm"
      @keydown.esc="onBoxEscape"
    >
      <c-llm-hub-detail
        v-if="repoCard !== null"
        :repo="repoCard"
        :tune="view.card?.kind === 'repo' && view.card.tune === true"
        :models="models"
        :failures="downloads.failures"
        :phone="phone"
        :door="door"
        :refusal="fetches.refusal.value"
        :busy="fetches.sending.value"
        :helper-id="helperId"
        :active="activeId"
        :quants="quants"
        :commit="actions.setOverrides"
        @back="() => void closeCard()"
        @download="(repo, path) => void fetches.download(repo, path)"
        @cancel="(repo, path) => void fetches.cancel(repo, path)"
        @folder="(id) => void actions.openFolder(id)"
      />
      <c-llm-card
        v-else-if="modelCard !== null"
        :model="modelCard.model"
        :tab="modelCard.tab"
        :phone="phone"
        :door="door"
        :commit="(patch) => actions.setOverrides(cardModelId, patch)"
        :active-llm="helperId"
        @back="backFromCard"
        @removed="() => void closeCard()"
        @folder="() => void actions.openFolder(cardModelId)"
        @tab="(next) => (view.card = { kind: 'model', id: cardModelId, tab: next })"
      />
      <c-llm-catalog
        v-else
        :phone="phone"
        :door="door"
        :refusal="fetches.refusal.value"
        :models="models"
        :helper-id="helperId"
        :server="server.data.value"
        :helper-line="helperLine"
        :restart-off="restartOff"
        @open="openCard"
        @download="(repo, path) => void fetches.download(repo, path)"
        @cancel="(repo, path) => void fetches.cancel(repo, path)"
        @tune="openTune"
        @restart="() => void actions.restart()"
        @folder="(id) => void actions.openFolder(id)"
      />
    </div>
  </c-settings-gate>
</template>

<style lang="sass" scoped>
.c-settings-llm
  display: flex
  flex-direction: column
  min-height: 100%
</style>
