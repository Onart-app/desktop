<script setup lang="ts">
import { computed } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { parseHelperId } from '@onart/contracts';

import {
  helperCard,
  helperFacts,
  helperPageFacts,
  KIND_ICONS,
  useHelperDetail,
  useHelperDownloadsStore,
} from '../../../entities/helpers/index.ts';
import { CDeleteAsks, useModelDelete } from '../../../features/model-delete/index.ts';
import { useOpenSourceKeys } from '../../../features/settings-nav/index.ts';
import { detailGapLine, useHubCard, useHubStatusRow } from '../../../shared/lib/index.ts';
import { CCatalogCard, CHubDetail, pageRow, stillCard } from '../../../shared/ui/index.ts';

import type { DoorState } from '../../../shared/lib/index.ts';

/**
 * `<c-helper-detail :id="id" :phone="phone" :refusal="…" :busy="busy" @back @download @cancel @folder />` — one helper model's page, in place of the list: the shared card frame (`c-hub-detail`: head with the crown
 * by the name and «Відкрити сторінку», the card its list draws, the description its source wrote, the status row «Не встановлено … Встановити» / «Завантаження … Скасувати» / ✓ «Встановлено» … «Відкрити теку», «Видалити», and the licence row)
 * with no file groups: a helper model is one file. A gated Hugging Face file with no token stored (`needsKey`) has its download locked and one row by the status row (`c-hub-detail`) whose «Додати токен» opens the keys page. A row the engine cannot run says why at its quiet mark by the name. «Видалити» goes through `useModelDelete` (a model that is here, whoever placed it; the toast offers «Скасувати»), the folder button of a model that is here shows its file selected, and a pick that named the file
 * falls back to the default. The page never picks (the cells do). It reads its own query; with nothing cached and no network it says so. Test ids: `helper-detail`, `helper-refusal`.
 */
const props = defineProps<{
  /** The row's id, `<kind>:<file>`. */
  id: string;
  phone: boolean;
  /** The door of the right «Моделі» for a device that is not this PC (`useModelsDoor`). */
  door?: DoorState | undefined;
  /** The last refusal of a download, as one fact line; null at rest. */
  refusal: string | null;
  /** A download is on its way: «Встановити» waits. */
  busy: boolean;
}>();
const emit = defineEmits<{
  back: [];
  download: [id: string];
  cancel: [id: string];
  folder: [kind: ReturnType<typeof parseHelperId>['kind']];
}>();

const kind = computed(() => parseHelperId(props.id).kind);
const query = useHelperDetail(() => props.id);
const detail = query.data;
const downloads = useHelperDownloadsStore();
const deletion = useModelDelete();
const openKeys = useOpenSourceKeys();
const ctx = computed(() => ({
  failures: downloads.failures,
  phone: props.phone,
  door: props.door,
}));
const present = computed(() => detail.value?.state.state === 'present');
/** The key row of the page (`c-hub-detail`): a gated file that is not here needs the token; the PC alone adds it. */
const keyRow = computed(() => ({
  needsKey: present.value ? undefined : detail.value?.needsKey,
  canAddKey: !props.phone,
}));
/** The card the list draws for this row, with its slot: the status row reads what the slot did. */
const listed = computed(() =>
  detail.value === undefined ? undefined : helperCard(detail.value, ctx.value),
);
const card = computed(() =>
  detail.value === undefined || listed.value === undefined
    ? undefined
    : { ...pageRow(listed.value), facts: helperPageFacts(detail.value) },
);
/** «Відкрити теку» of a model that is here shows its file in the folder, selected; before it is here the kind's folder opens. */
function showFile(): void {
  if (present.value) {
    void deletion.reveal({ kind: 'helper', id: props.id });
  } else {
    emit('folder', kind.value);
  }
}
const { stateRow, actOnCard } = useHubStatusRow({
  listed: () =>
    listed.value === undefined || detail.value === undefined
      ? undefined
      : {
          size: listed.value.size,
          word: listed.value.word,
          hint: listed.value.hint,
          action: listed.value.action,
          refused: listed.value.refused,
          ...(listed.value.locked === true ? { locked: true as const } : {}),
          running: ['queued', 'downloading'].includes(detail.value.state.state),
          file: detail.value.file,
        },
  bytes: () => (present.value ? (detail.value?.bytes ?? 0) : null),
  phone: () => props.phone,
  door: () => props.door,
  blocked: () => deletion.block('helper', props.id),
  // a model that is here goes whoever placed it (a file placed by hand to the Recycle Bin)
  removable: () => present.value,
  send: (_path, cancel) => {
    if (cancel) {
      emit('cancel', props.id);
    } else {
      emit('download', props.id);
    }
  },
});
/** The page's query as the card frame reads a repo: the row's page is its link, its examples are the pictures, its source's text is the description. */
const frameDetail = computed(() =>
  detail.value === undefined
    ? undefined
    : {
        ...detail.value,
        url: detail.value.page ?? '',
        // the examples the source lists: the result of each (a pair opens in the viewer as a comparison with its input)
        images: detail.value.pictures.map((picture) => ({
          thumb: picture.after.thumb,
          prompt: picture.caption,
          before: picture.before === undefined ? undefined : { thumb: picture.before.thumb },
        })),
        document: detail.value.document,
      },
);
const frame = useHubCard(
  () => props.id,
  { data: frameDetail, isPending: query.isPending, isError: query.isError, error: query.error },
  {
    facts: helperFacts,
    gap: (error) => detailGapLine(error, w().web.widgets.cSettingsHelpers.noModel),
  },
);
</script>

<template>
  <c-hub-detail
    class="c-helper-detail"
    test-prefix="helper"
    :icon="KIND_ICONS[kind]"
    :repo="id"
    v-bind="{ ...frame, ...keyRow }"
    :url="detail?.page"
    :marks="card?.marks"
    :provider="card?.provider"
    :refusal="refusal"
    :row="stateRow"
    :placed="detail?.state.state === 'present' && detail.state.byHand === true"
    :busy="busy"
    @back="emit('back')"
    @install="actOnCard(false)"
    @cancel="actOnCard(true)"
    @folder="showFile"
    @add-key="(name) => void openKeys(name)"
    @remove="() => void deletion.remove('helper', [id])"
  >
    <template v-if="card !== undefined && detail !== undefined" #card>
      <c-catalog-card
        still
        test-prefix="helper"
        v-bind="stillCard(card)"
        :thumb-icon="KIND_ICONS[detail.kind]"
      />
    </template>
    <c-delete-asks :asks="deletion" />
  </c-hub-detail>
</template>

<style lang="sass" scoped>
// the page fills the section, so its wait stands in the page's centre
.c-helper-detail
  flex: 1
</style>
