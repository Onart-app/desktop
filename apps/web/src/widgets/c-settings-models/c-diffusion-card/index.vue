<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { useQuery } from '@tanstack/vue-query';
import { computed } from 'vue';

import {
  cardPictures,
  cardUrl,
  failureOf,
  pageCard,
  paramRows,
  rowSlot,
  useDiffusionDetail,
} from '../../../entities/diffusion/index.ts';
import {
  groupWords,
  hasOwnWeights,
  useModelDownloadsStore,
  useModelFilesOf,
} from '../../../entities/model-files/index.ts';
import { useSettingsReadOnly } from '../../../entities/settings/index.ts';
import { CDeleteAsks, useModelDelete } from '../../../features/model-delete/index.ts';
import { useOpenSourceKeys } from '../../../features/settings-nav/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import {
  actsShown,
  detailGapLine,
  drawnRow,
  installedStatus,
  licenseFact,
  refusedBy,
  statusRow,
} from '../../../shared/lib/index.ts';
import {
  CCatalogCard,
  CDivider,
  CHubDetail,
  CHubSection,
  stillCard,
} from '../../../shared/ui/index.ts';
import CDiffusionFiles from '../c-diffusion-files/index.vue';
import CDiffusionHub from '../c-diffusion-hub/index.vue';
import CDiffusionLocal from '../c-diffusion-local/index.vue';
import CDiffusionParams from '../c-diffusion-params/index.vue';
import { useModelParams } from '../use-model-params.ts';
import { useModelActions } from '../use-model-actions.ts';

import type { ModelParamsPatch } from '@onart/contracts';
import type { DetailFacts, DoorState } from '../../../shared/lib/index.ts';

/**
 * `<c-diffusion-card :id="id" :phone="false" @back />` — a catalog model's page (one page for every model, installed or not), in place of the list, on the kit's frame
 * (`c-hub-detail`, the one the «LoRA» and «Асистент» pages stand on): ← «Назад» [Esc] · the name · `external-link` «Відкрити сторінку» (the card repo, when the model has one),
 * the card the catalog's list draws (`c-catalog-card` `still`), the status row in
 * every state at one place — «Не встановлено · розмір … Встановити» (queues the model's chosen files, the recommended version while no pick is stored), «Завантаження · 42 % … Зупинити»,
 * ✓ «Встановлено · розмір · Відкрити теку … Видалити» (`models.openFolder`; «Видалити» is a text button, PC only, while the model's own weights are on disk: it deletes at once, the toast «Модель видалено»
 * [Скасувати] brings the files back; disabled with its reason while a job needs the model) —, the picture strip, «Файли» (`c-diffusion-files`: the model's files on the kit's two-line
 * rows — the check or the download icon, the variant menu with «Автоматично» and its fit marks, «Також на диску», the GPU / CPU switch), «Параметри» on the settings sub-page behind the status row's «Налаштувати» (`c-diffusion-params`, with the ranges of
 * `models.list`, once the model is whole on disk) and «Опис» (the catalog's own text, then the card's README, as one document, 4 lines high at most). What stayed after a delete because another model needs it is
 * said once in «Файли». Test ids: those of `c-hub-detail` with the prefix `diffusion` (`diffusion-detail`, `-refusal`, `-readme`, `-install`, `-cancel`, `-folder`, `-delete`, `-back`, `-open-hf`). A model file of the user's own (`local`) has no picture and no «Відкрити сторінку», has «Видалити» like any model (its file goes to the Recycle Bin), says «Файл» (`c-diffusion-local`: the file, its folder, the family and the select «Родина») before «Файли», and its status row carries the hand.
 */
const t = () => w().web.widgets.cSettingsModels;
const props = defineProps<{
  id: string;
  /** A Hugging Face repo's page names its repo too: the studio opens it by it. */
  repo?: string | undefined;
  phone: boolean;
  /** The door of the right «Моделі» for a device that is not this PC (`useModelsDoor`): downloads, stops and deletes follow it. */
  door?: DoorState | undefined;
}>();
const emit = defineEmits<{
  back: [];
}>();

const { orpc } = useStudioApi();
const detail = useDiffusionDetail(
  () => props.id,
  () => props.repo,
);
const list = useQuery(orpc.models.list.queryOptions());
// the page's file listing is the one «Файли» reads: a file queued or on its way turns the row to «Завантаження» at once (the catalog's `installed` follows)
// a Hugging Face repo is no registered model: it has no files to list on this PC (the studio refuses an id nobody registered)
const files = useModelFilesOf(() => (props.repo === undefined ? [props.id] : []));
const openKeys = useOpenSourceKeys();
const actions = useModelActions(() => files.data.value);
const downloads = useModelDownloadsStore();
const params = useModelParams();
const deletion = useModelDelete();

const data = computed(() => detail.data.value);
const gap = computed(() =>
  detail.isError.value ? detailGapLine(detail.error.value, t().notInCatalog) : null,
);
/** The parameters' rows: the ranges are `models.list`'s, so a model that is not there has none; a model that is not whole on disk has none either (the studio cannot run it). */
const info = computed(() => list.data.value?.find((one) => one.id === props.id));
const rows = computed(() =>
  info.value === undefined || data.value === undefined || data.value.installed !== 'complete'
    ? null
    : paramRows(info.value, data.value),
);
const commit = (patch: ModelParamsPatch) => params.commit(props.id, patch);

/** The frame's facts: the list's card says them all, so only the manifest's licence is the frame's (the page's closing line). */
const frameFacts = computed<DetailFacts | null>(() =>
  data.value === undefined
    ? null
    : {
        parts: [],
        marks: 0,
        // a file of his own has no licence to name: its page has no closing row
        license:
          data.value.local === undefined
            ? licenseFact(
                data.value.license.name,
                data.value.license.commercial,
                data.value.license.url,
              )
            : null,
      },
);
const pictures = computed(() => (data.value === undefined ? [] : cardPictures(data.value)));
const card = computed(() => (data.value === undefined ? undefined : pageCard(data.value)));
/** «Опис»: the catalog's own text, then the card's README, as the one document the backend made of both. */
const description = computed(() =>
  data.value === undefined || data.value.local !== undefined ? [] : data.value.document,
);

// the model's own values are settings: another device edits them while its right «Налаштування» is on
const paramsReadOnly = useSettingsReadOnly();

/** «Видалити» is there while the model's own weights are on disk (not only an encoder another model holds), and always on a model of his own (its file is here); a device with a door shows it. */
const removable = computed(
  () =>
    actsShown(props) && (data.value?.local !== undefined || hasOwnWeights(files.data.value ?? [])),
);
/**
 * The status row, in the state the model is in: the card's slot decides whether a download runs and what it fetches (`rowSlot`, the list's own decision),
 * what is on disk makes it «Встановлено» only when the chosen variant's files are all here; «Відкрити теку» is the PC's.
 */
const stateRow = computed(() => {
  const one = data.value;
  if (one === undefined) {
    return null;
  }
  const slot = rowSlot(
    one,
    {
      word:
        groupWords(files.data.value ?? [], {
          failures: downloads.failures,
        }).get(props.id) ?? null,
      failure: failureOf(downloads.failures, props.id),
    },
    props,
  );
  return drawnRow(
    statusRow({
      installed:
        one.installed === 'complete'
          ? installedStatus(one.bytes - one.missingBytes, !props.phone, 'model')
          : null,
      fetch: { ...slot, hint: slot.title },
      removable: removable.value,
      blocked: refusedBy(props) ?? deletion.block('model', props.id),
    }),
    props.phone,
  );
});

/** «Встановити»: the model's chosen files (the recommended version while no pick is stored) go to the queue. */
function install(): void {
  const hub = data.value?.hub;
  void (hub === undefined ? actions.downloadModels([props.id]) : actions.installRepo(hub));
}
</script>

<template>
  <c-hub-detail
    class="c-diffusion-card"
    test-prefix="diffusion"
    icon="models"
    :repo="id"
    :title="data?.label ?? info?.name ?? id"
    :url="cardUrl(data)"
    :stats="card?.stats"
    :provider="card?.provider"
    :marks="card?.marks"
    :placed="data?.local !== undefined"
    :pending="detail.isPending.value"
    :gap="gap"
    :facts="frameFacts"
    :refusal="actions.refusal.value?.join(', ') ?? null"
    :images="pictures"
    :description="description"
    :row="stateRow"
    :busy="actions.sending.value"
    :needs-key="data?.hub?.needsKey"
    :can-add-key="!phone"
    @back="emit('back')"
    @install="install"
    @cancel="() => void actions.stop(id)"
    @folder="() => void actions.openFolder(id)"
    @add-key="(name) => void openKeys(name)"
    @remove="() => void deletion.remove('model', [id])"
  >
    <template v-if="card !== undefined && data?.local === undefined" #card>
      <c-catalog-card still test-prefix="diffusion" thumb-icon="models" v-bind="stillCard(card)" />
    </template>
    <c-divider />
    <c-delete-asks :asks="deletion" />
    <c-diffusion-local
      v-if="data?.local !== undefined"
      :id="id"
      :local="data.local"
      :runnable="data.unbuilt === undefined"
      :bytes="data.unbuilt === undefined ? undefined : data.bytes"
    />
    <c-diffusion-hub v-if="data?.hub !== undefined" :detail="data" />
    <!-- a file that cannot run is no model of the file listing, and a repo's files are not on this PC yet -->
    <c-diffusion-files v-else-if="data?.unbuilt === undefined" :id="id" />
    <template v-if="rows !== null" #settings>
      <c-hub-section :title="t().params">
        <c-diffusion-params :rows="rows" :phone="paramsReadOnly" :commit="commit" />
      </c-hub-section>
    </template>
  </c-hub-detail>
</template>

<style lang="sass" scoped>
// the page fills the section, so its wait stands in the page's centre
.c-diffusion-card
  flex: 1
</style>
