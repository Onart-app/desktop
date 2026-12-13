<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query';
import { computed, nextTick, ref, watch } from 'vue';

import { useModelDownloads } from '../../../entities/downloads/index.ts';
import { useHelper, useLlmView } from '../../../entities/llm/index.ts';
import { CLOUD_SECTION } from '../../../entities/local-models/index.ts';
import { modelCaptionOf } from '../../../entities/memory/index.ts';
import { useSettings } from '../../../entities/settings/index.ts';
import { useComposer, useReadiness } from '../../../features/compose/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { useSettingsNav } from '../../../features/settings-nav/index.ts';
import { isLoopbackHost } from '../../../shared/lib/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import {
  CCellSelect,
  CSearchField,
  CSegmented,
  SERVER_ROW,
  serverRow,
} from '../../../shared/ui/index.ts';

import { useOpenModelCatalog } from '../open-catalog.ts';
import { FIND_MODEL_ROW, MODEL_FILTERS, modelMenu } from './model-menu.ts';
import { SERVER_PICK, serverPicks } from './server-picks.ts';

import type { MenuEntry } from '../../../shared/ui/index.ts';
import type { ModelFilter } from './model-menu.ts';
const t = () => w().web.widgets.cParamsPanel;

/** The value of the helper menu's last row, which leaves for the «Асистент» section's Hugging Face list instead of choosing a model. */
const FIND_LLM = '__find-llm';
/** The value of the helper menu's row that stands in the list's place while the other server does not answer: it opens the server's connection page. */
const OPEN_SERVER = '__open-server';
/** The least width of the cells' menus in px (the «Модель» menu's only while its filter shows): a model id of a server, «Інший сервер» and the filter's three words fit whole. */
const MENU_WIDTH = 320;

/**
 * «Модель | Асистент»: two select cells divided by a hairline. «Модель» is built only from `models.list`; with no model installed it reads «Оберіть модель» and its menu holds «Знайти модель» alone. «Асистент» is the prompt
 * helper ✦, and its menu is the one place the helper is chosen (`entities/llm` `useHelper`: one `settings.set` per change, a toast): a head row «Інший сервер» with a switch (the helper's
 * source), a divider, the list — the models on this PC (the switch off; `llm.local.active`) or the models the server's last check listed (on; `llm.model`; with no connection the list's place says so and nothing can be picked) —,
 * a divider and «Знайти LLM» (the section's Hugging Face list, as «Знайти LoRA» does for the LoRAs; only with the switch off). The «Модель» menu is one list (`modelMenu`): this PC's models, then the «Сервери» head and the models of the one provider chosen in «Хмарні моделі» (`cloud.active`) under its logo, name and count, and after a divider «Знайти модель» (the «Моделі зображень» catalog); while both groups have a row, a filter well «Усі | Цей ПК | Сервери» stands in its head (the session's UI state, `modelFilter`), and over twelve rows a search above it (`modelQuery`, found among the listed rows, cleared with the menu; test id `model-search`); nothing is written to the profile or the request. The cell says the helper's state by its own tone and tooltip (`reason`: «Асистент запускається», «Немає зʼєднання з сервером»), never in a line, while it is not at rest. On another device than this PC the choice is the studio's, not the phone's:
 * the cell shows the name and nothing else. The LoRAs have their own row under it (`c-lora-row`).
 */
const menuOpen = defineModel<boolean>('menuOpen', { default: false });
const composer = useComposer();
// the model's own state is its cell's word: its files on the download chain, its missing files; being out of memory is no fault (a job loads
// the model itself) and the engine's lack is said where the engine is (the readiness view's other states)
const readiness = useReadiness(composer);
const downloads = useModelDownloads(() => composer.info.value?.id);
const modelNote = computed(
  () =>
    modelCaptionOf({
      filesMissing: readiness.value.kind === 'files-missing',
      downloads: downloads.value,
    }) ?? undefined,
);
const helper = useHelper();
const llmView = useLlmView();
const settings = useSettingsNav();
// the form follows the device, not the width (these procedures are PC-only)
const phone = !isLoopbackHost(window.location.hostname);

const openModelCatalog = useOpenModelCatalog();

/** Which models the «Модель» menu lists: UI state for the session, never written to a profile or a request. */
const modelFilter = ref<ModelFilter>('all');
/** What is typed in the menu's search: UI state while the menu is open, found among the listed rows only (nothing is asked of the studio). */
const modelQuery = ref('');
watch(menuOpen, (open) => {
  if (!open) {
    modelQuery.value = '';
  }
});
const cloudSettings = useSettings();
// the menu lists the models whose set lacks a part too, grey (`models.list` with `missing`); the composer reads the models that can run
const { orpc } = useStudioApi();
const listed = useQuery(orpc.models.list.queryOptions({ input: { missing: true } }));
const modelList = computed(() =>
  modelMenu(listed.data.value ?? composer.models.value ?? [], modelFilter.value, {
    active: cloudSettings.data.value?.cloud?.active,
    hosts: Object.fromEntries(
      (cloudSettings.data.value?.cloud?.connections ?? []).map((one) => [one.id, one.host]),
    ),
    query: modelQuery.value,
  }),
);
const modelEntries = computed<MenuEntry[]>(() => modelList.value.entries);
const filterOptions = computed(() =>
  MODEL_FILTERS.map((value) => ({ value, label: t().modelFilter[value] })),
);
const helperEntries = computed<MenuEntry[]>(() => {
  const cell = helper.cell.value;
  return [
    serverRow(cell.external),
    ...(cell.external
      ? serverPicks(helper.saved.value?.servers ?? [], helper.saved.value?.active)
      : []),
    'sep' as const,
    ...(cell.connect
      ? [
          // a server that does not answer is already the cell's word, so the row stands alone; one that answered with no model says so first
          ...(cell.reason === null && cell.empty !== null
            ? [{ head: cell.empty, note: true }]
            : []),
          {
            value: OPEN_SERVER,
            label: w().common.connectServer,
            icon: 'server' as const,
            action: true,
          },
        ]
      : cell.empty === null
        ? cell.choices.map((choice) => ({
            value: choice.id,
            label: choice.name,
            ...(choice.quant === '' ? {} : { meta: choice.quant }),
          }))
        : [{ head: cell.empty, note: true }]),
    ...(cell.external
      ? []
      : [
          'sep' as const,
          { value: FIND_LLM, label: t().findLlm, icon: 'search' as const, action: true },
        ]),
  ];
});
// nothing is claimed until the settings arrive: «Інший сервер» is the answer of a missing source, not of a studio that did not reply
const loaded = computed(() => helper.saved.value !== null);

/** The «Асистент» cell is drawn unless this device only reads and there is nothing to read: a click would do nothing there, yet the cell would hold half the row. */
const assistantCell = computed(() => !phone || helper.cell.value.value !== null || !loaded.value);

function chooseModel(value: string | readonly string[] | null): void {
  if (typeof value === 'string') {
    composer.selectModel(value);
  }
}

function chooseHelper(value: string | readonly string[] | null): void {
  if (typeof value !== 'string' || value === helper.cell.value.value) {
    return;
  }
  void (helper.cell.value.external ? helper.pickServerModel(value) : helper.choose(value));
}

async function onAction(value: string): Promise<void> {
  if (value === SERVER_ROW) {
    await (helper.cell.value.external ? helper.disconnect() : helper.connect());
  } else if (value === FIND_LLM) {
    llmView.installed = false;
    llmView.card = null;
    // the menu gives focus back to the cell right after this handler returns; settings records the opener when it opens, so wait
    await nextTick();
    settings.open('other', 'llm');
  } else if (value.startsWith(SERVER_PICK)) {
    // the menu stays open on the server chosen, whose models the list shows next; one fact with the page's «Для асистента»: `llm.active`
    const id = value.slice(SERVER_PICK.length);
    const server = helper.saved.value?.servers?.find((one) => one.id === id);
    if (server !== undefined) {
      await helper.useServer(server.id, server.host);
    }
  } else if (value === OPEN_SERVER) {
    // the server's connection settings are «Хмарні моделі»
    await nextTick();
    settings.open('other', CLOUD_SECTION);
  }
}

async function onModelAction(value: string): Promise<void> {
  if (value === FIND_MODEL_ROW) {
    await openModelCatalog();
  }
}
</script>

<template>
  <section class="c-model-cells" :aria-label="t().modelAndAssistant">
    <div class="c-model-cells__row" :class="{ 'c-model-cells__row_single': !assistantCell }">
      <c-cell-select
        class="c-model-cells__cell"
        v-model:open="menuOpen"
        :label="w().web.entities.modelFiles.roles.diffusion"
        :note="modelNote"
        :entries="modelEntries"
        :min-width="modelList.filter || modelList.search ? MENU_WIDTH : undefined"
        :empty-text="composer.away.value ? w().common.modelAway : w().common.chooseModel"
        :summary="composer.info.value?.name"
        :model-value="composer.info.value?.id ?? null"
        @update:model-value="chooseModel"
        @action="(value) => void onModelAction(value)"
      >
        <template v-if="modelList.filter || modelList.search" #head>
          <c-search-field
            v-if="modelList.search"
            v-model:search="modelQuery"
            class="c-model-cells__search"
            :placeholder="t().modelSearch"
            testid="model-search"
          />
          <c-segmented
            v-if="modelList.filter"
            v-model="modelFilter"
            class="c-model-cells__filter"
            :label="t().modelFilter.label"
            :options="filterOptions"
          />
        </template>
      </c-cell-select>
      <c-cell-select
        v-if="assistantCell"
        class="c-model-cells__cell"
        :label="w().common.assistant"
        align="end"
        :readonly="phone"
        :hint="phone ? undefined : (helper.cell.value.reason ?? undefined)"
        :empty-text="loaded ? t().noHelper : '…'"
        :min-width="MENU_WIDTH"
        :summary="helper.cell.value.external ? (helper.cell.value.value ?? undefined) : undefined"
        :entries="helperEntries"
        :model-value="loaded ? helper.cell.value.value : null"
        @update:model-value="chooseHelper"
        @action="(value) => void onAction(value)"
      />
    </div>
  </section>
</template>

<style lang="sass" scoped>
.c-model-cells
  min-width: 0

// the filter well in the «Модель» menu's head: the menu's whole width, its three items sharing it, a hairline under it
.c-model-cells__filter
  display: flex
  width: 100%
  :deep(.c-segmented__item)
    flex: 1

// the search at the menu's top: on the page's insets, the menu's hairline under it
.c-model-cells__search
  +page-padding

.c-model-cells__row
  display: grid
  // the cells never stack: a long name is cut with an ellipsis
  +cell-row(null)
  // the cell at the body's right edge (the last one) ends where the other
  // sections' trailing controls end (--scroll-pad-end)
  &_single
    grid-template-columns: minmax(0, 1fr)
  :deep(.c-cell-select:last-child)
    padding-right: var(--scroll-pad-end, #{space(4)})
</style>
