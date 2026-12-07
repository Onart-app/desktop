<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed } from 'vue';

import {
  detailFacts,
  detailFiles,
  detailGap,
  keyRefusal,
  loraCard,
  useHubDetail,
  useLoraCatalog,
} from '../../../entities/lora/index.ts';
import { useStoredKeys } from '../../../entities/settings/index.ts';
import {
  CDeleteAsks,
  removeAt,
  useModelDelete,
  useRepoDelete,
} from '../../../features/model-delete/index.ts';
import { useOpenSourceKeys } from '../../../features/settings-nav/index.ts';
import {
  actsShown,
  bytesHere,
  filesHere,
  refusedBy,
  sendThrough,
  useHubCard,
  useHubStatusRow,
} from '../../../shared/lib/index.ts';
import {
  CCatalogCard,
  CHubDetail,
  CHubDownloads,
  pageRow,
  stillCard,
} from '../../../shared/ui/index.ts';
import CLoraHubWords from '../c-lora-hub-words/index.vue';

import type { FileFailure } from '../../../entities/lora/index.ts';
import type { DoorState } from '../../../shared/lib/index.ts';
import type { HubFileGroup } from '../../../shared/ui/index.ts';
import type { HubRepo } from '@onart/contracts';

/**
 * `<c-lora-hub-detail :model="id" :repo="repo" :local="null" :failures="failures" :phone="phone" :refusal="…" @back @download @cancel @folder @save />` — one LoRA's page, replacing the list in the section's body: the shared card frame (`c-hub-detail`: head, wait, status line, refusal, the card its list draws
 * (`c-catalog-card` `still`), the status row in every state — «Не встановлено … Встановити», «Завантаження … Скасувати», ✓ «Встановлено», the size on disk, «Відкрити теку» [PC],
 * «Видалити» —, the strip of pictures, «Опис») with «Тригери» and «Файли» (36 px rows: path · a word only where needed · size · the row's slot; a file that does not fit has no icon)
 * between them. «Тригери» holds a field per file of the LoRA that is on this PC, where the words are edited — on the page's settings sub-page, behind the status row's «Налаштувати» — (`save`; the words of the repo's card as plain chips otherwise). A file of the user's own
 * the hub does not know (`local`, the row the list drew) has no hub detail: its page is the card, the status row (its «Видалити» sends the file to the Recycle Bin) and the field of
 * its words, read from the catalog. The licence is said once, in the card's column; where the repo gives its page the word is a link to it. The detail reads its own query; with nothing cached and no network it says so (`wifi-off`). The list's freshness («оновлено о 17:51»)
 * is not repeated here while it is fresh; offline, rate-limited or failed it shows. The viewer of the pictures follows the window's width while
 * `phone` — the device — governs downloads only. A file that is here, whoever placed it, has the icon buttons «Показати в теці» (the PC) and «Видалити», and a file placed by hand wears the hand after its name;
 * the status row's «Видалити» deletes every file of the repo that is here (the toast «LoRA видалено» [Скасувати] brings them back). A gated repo with no Hugging Face token stored and a Civitai repo that refused a download made without a key (`needsKey`) have their downloads locked; one row by the status row (`c-hub-detail`) whose «Додати токен» / «Додати ключ» opens the keys page stands for them and, while no Civitai key is stored, for every Civitai repo (it is tried without a key); a Civitai download the key failed (`denied`) reads «Ключ не підійшов» as the page's refusal line.
 */
const t = () => w().web.widgets.cSettingsLoras;
const props = defineProps<{
  model: string;
  repo: string;
  /** The row of a file the hub does not know, when the page is its; null for a repo of the hub. */
  local: HubRepo | null;
  failures: Readonly<Record<string, FileFailure>>;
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
  download: [repo: string, path: string];
  cancel: [repo: string, path: string];
  folder: [];
  save: [name: string, words: string[]];
}>();

const query = useHubDetail(
  () => props.model,
  () => (props.local === null ? props.repo : null),
);
/** The catalog entries of the files that are here, whose words the page edits. */
const catalog = useLoraCatalog(() => props.model);
/** The repo as this PC has it (the studio matches a file placed by hand to a repo file by name and size). */
const detail = query.data;
const hubCard = useHubCard(() => props.repo, query, {
  facts: detailFacts,
  gap: detailGap,
});
/** The frame's props: the hub's answer, or for a file the hub does not know the file itself (nothing is awaited, there are no pictures or description). */
const card = computed(() =>
  props.local === null
    ? hubCard.value
    : {
        pending: false,
        gap: null,
        title: props.local.name,
        url: undefined,
        facts: { parts: [], marks: 0, license: null },
        images: [],
        description: [],
      },
);
/** The last refusal of a press, else the key a Civitai download failed for. */
const pageRefusal = computed(() => props.refusal ?? keyRefusal(props.repo, props.failures));
const deletion = useModelDelete();
const openKeys = useOpenSourceKeys();
const keys = useStoredKeys();
/**
 * The source whose key row the page draws: the one the repo's download is locked for (`needsKey`), and a Civitai model's while no Civitai key is stored, refused or not
 * (a Civitai download is tried without a key and may be refused). Nothing while the settings are awaited (a stored key would flash the row) and for a file of his own.
 */
const keyRow = computed(() => {
  const shown = props.local === null ? detail.value : undefined;
  if (shown === undefined) {
    return undefined;
  }
  const unknown = keys.settings.data.value === undefined;
  return (
    shown.needsKey ??
    (shown.provider === 'civitai' && !unknown && !keys.isSet('civitai') ? 'civitai' : undefined)
  );
});
/** The files that are here: the file's path in the repo → its catalog name (what `loras.delete` takes). */
const here = computed(() => filesHere(detail.value?.files ?? []));
/** What `loras.delete` takes: the files here, whoever placed them; for a file of his own the hub does not know, the catalog name of its one file. */
const deletable = computed<ReadonlyMap<string, string>>(() => {
  const own = props.local?.local?.name;
  return props.local === null ? here.value : new Map(own === undefined ? [] : [[own, own]]);
});
const { rights } = useRepoDelete(deletion, 'lora', { here: () => deletable.value });
const entries = computed(() => {
  const names = new Set(props.local === null ? here.value.values() : [props.local.local?.name]);
  return (catalog.data.value ?? []).filter((entry) => names.has(entry.name));
});
/** The card the list draws for this repo, with its slot: the status row reads what the slot says (the running word, the file it acts on). */
const listed = computed(() => {
  const repo = props.local ?? detail.value;
  return repo === undefined
    ? undefined
    : loraCard(repo, { failures: props.failures, phone: props.phone, door: props.door });
});
/** The card as the page shows it (no slot: the status row says what the slot did). */
const row = computed(() => (listed.value === undefined ? undefined : pageRow(listed.value)));
/** The status row in the state the repo is in: what the files here take on disk, or what a download fetches and how it goes. */
const status = useHubStatusRow({
  listed: () => listed.value,
  bytes: () =>
    props.local !== null
      ? (entries.value[0]?.sizeBytes ?? props.local.local?.sizeBytes ?? null)
      : here.value.size === 0
        ? null
        : bytesHere(detail.value?.files ?? []),
  phone: () => props.phone,
  door: () => props.door,
  ...rights,
  send: sendThrough(emit, () => props.repo),
});
const { actOnCard, send, stateRow } = status;

/** The lines `c-hub-downloads` draws: the entity's decisions without its types; the one group «Файли». */
const groups = computed<HubFileGroup[]>(() => [
  {
    key: 'files',
    title: t().files,
    prefix: 'lora',
    files:
      detail.value === undefined
        ? []
        : detailFiles(detail.value.repo, detail.value.files, {
            needsKey: detail.value.needsKey,
            keyLocked: detail.value.keyLocked,
            failures: props.failures,
            phone: props.phone,
            door: props.door,
          }).map((row) => {
            const name = deletable.value.get(row.file.path);
            return {
              path: row.file.path,
              word: row.word,
              hint: row.title,
              size: row.size,
              action: row.slot.action,
              label: row.slot.label,
              refused: row.slot.refused,
              ...(row.slot.locked === true ? { locked: true as const } : {}),
              placed: row.slot.placed === true,
              ...(name !== undefined && !props.phone ? { reveal: true } : {}),
              ...(!actsShown(props) || name === undefined
                ? {}
                : {
                    remove: {
                      blocked: refusedBy(props) ?? deletion.block('lora', name),
                    },
                  }),
            };
          }),
  },
]);
/** «Показати в теці» of a line: the file by its catalog name. */
function revealFile(_group: string, path: string): void {
  const name = deletable.value.get(path);
  if (name !== undefined) {
    void deletion.reveal({ kind: 'lora', name });
  }
}
/** «Файли» only while the repo has two files or more: with one, the status row is the file's whole page. */
const listFiles = computed(() => props.local === null && (groups.value[0]?.files.length ?? 0) > 1);
</script>

<template>
  <c-hub-detail
    class="c-lora-hub-detail"
    test-prefix="lora"
    icon="lora"
    :repo="repo"
    :refusal="pageRefusal"
    v-bind="card"
    :stats="row?.stats"
    :marks="row?.marks"
    :provider="row?.provider"
    :row="stateRow"
    :placed="local !== null"
    :busy="busy"
    :needs-key="keyRow"
    :can-add-key="!phone"
    @back="emit('back')"
    @install="actOnCard(false)"
    @cancel="actOnCard(true)"
    @folder="emit('folder')"
    @add-key="(name) => void openKeys(name)"
    @remove="() => void deletion.remove('lora', [...deletable.values()])"
  >
    <template v-if="row !== undefined" #card>
      <c-catalog-card still test-prefix="lora" v-bind="stillCard(row)" />
    </template>
    <c-lora-hub-words
      v-if="entries.length === 0"
      :words="detail?.triggerWords ?? []"
      :entries="entries"
      @save="(name, words) => emit('save', name, words)"
    />
    <c-hub-downloads
      v-if="listFiles"
      test-prefix="lora"
      :groups="groups"
      @download="(_group, path) => send(path, false)"
      @cancel="(_group, path) => send(path, true)"
      @remove="(_group, path) => void removeAt(deletion, 'lora', deletable, path)"
      @reveal="revealFile"
    />
    <c-delete-asks :asks="deletion" />
    <template v-if="entries.length > 0" #settings>
      <c-lora-hub-words
        :words="detail?.triggerWords ?? []"
        :entries="entries"
        @save="(name, words) => emit('save', name, words)"
      />
    </template>
  </c-hub-detail>
</template>

<style lang="sass" scoped>
// the page fills the section, so its wait stands in the page's centre
.c-lora-hub-detail
  flex: 1
</style>
