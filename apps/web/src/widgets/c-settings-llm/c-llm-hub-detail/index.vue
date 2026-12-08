<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { chosenQuantOf, quantsOfModel, storedQuantOf } from '@onart/contracts';
import { computed } from 'vue';

import {
  detailFacts,
  detailGap,
  fileNameOf,
  isDownloaded,
  llmCard,
  modelsOf,
  projectorRows,
  quantRows,
  useHelperChoice,
  useLlmHubDetail,
} from '../../../entities/llm/index.ts';
import { NEXT_TASK } from '../../../entities/model-files/index.ts';
import {
  CDeleteAsks,
  fateHint,
  fateToast,
  quantFate,
  removeVision,
  useModelDelete,
  useRepoDelete,
} from '../../../features/model-delete/index.ts';
import { useOpenSourceKeys } from '../../../features/settings-nav/index.ts';
import { useSettingsReadOnly } from '../../../entities/settings/index.ts';
import {
  actsShown,
  bytesHere,
  filesHere,
  fitReading,
  refusedBy,
  useHubCard,
  sendThrough,
  useHubStatusRow,
} from '../../../shared/lib/index.ts';
import {
  CCatalogCard,
  CHubDetail,
  CHubDownloads,
  CHubSection,
  pageRow,
  showToast,
  stillCard,
} from '../../../shared/ui/index.ts';
import CLlmParams from '../c-llm-params/index.vue';

import type { FileFailure, Refusal } from '../../../entities/llm/index.ts';
import type { DoorState } from '../../../shared/lib/index.ts';
import type { HubFileGroup, HubFileRow } from '../../../shared/ui/index.ts';
import type { LlmInstalled, LlmModelOverrides, LlmModelOverridesPatch } from '@onart/contracts';

/**
 * `<c-llm-hub-detail :repo="repo" :models="installed" :failures="failures" :phone="phone" :refusal="…" :helper-id="id" :commit="commit" @back @download @cancel @folder />` — one Hugging Face model's
 * page, replacing the list in the section's body: the shared card frame (`c-hub-detail`: head, wait, status line, refusal, the card its list draws
 * (`c-catalog-card` `still`), the status row in every state — «Не встановлено … Встановити» [the recommended quant], «Завантаження … Скасувати», ✓ «Встановлено», the size on disk, «Відкрити теку» [PC],
 * «Видалити» —, pictures, «Опис») with «Кванти» (36 px rows: the label, «рекомендований», whether it fits, «≈ 4,4GB VRAM», the size, the word, one slot; the studio's order, the biggest first; a split file «не підтримується», no slot),
 * «Зір» (the projectors, the studio's pick «типовий») and, while a model of the repo is on this PC, «Параметри» (`c-llm-params` of the one that answers the helper, else the biggest) on the page's settings sub-page (the `settings` slot, behind the status row's «Налаштувати»; the GPU / CPU choice has no other home, so it stays there; `tune` opens the page on it). «покладено вручну» is the status row's icon (`placed`). The page picks no helper (the parameters panel's cell does). It reads its own query; with nothing cached
 * and no network it says so (`wifi-off`). A file that is here (a quant or a projector, whoever placed it) has the icon buttons «Показати в теці» (the PC) and «Видалити» (the model and its projector, unless another quant pairs it; a projector asks once, naming the quants that pair it), a file placed by hand wears the hand after its name, and the status
 * row's «Видалити» deletes every quant of the repo that is here (a file placed by hand with a quant's hash is the repo's — «покладено вручну» in the status line); what stayed because another model needs it is said once in the status line.
 * «Кванти» is the model's choice of the quant it runs (the «Зір» picker's form): the chosen one (`chosenQuantOf` over `quants` and `active`) stands on the accent, a press on another
 * of its quants that is here picks it (one `settings.set` of `llm.local.quants`, and `llm.local.active` while the model is the assistant's: the next call runs it, nothing loads),
 * and any quant may be deleted: the trash's tooltip says beforehand which quant becomes chosen or that the assistant (`helperId`) is left with none, the toast says it after.
 * The licence is said once, in the page's last row; the quants and the vision are said once, in their groups, and what stayed after a delete in the delete's toast.
 * A gated repo with no Hugging Face token stored (`needsKey`) has its downloads locked and one row by the status row (`c-hub-detail`) whose «Додати токен» opens the keys page. Test ids: `llm-detail`, `llm-files`, `llm-readme`, `llm-refusal`.
 */
const t = () => w().web.widgets.cSettingsLlm;
const props = defineProps<{
  repo: string;
  /** The models on this PC: the repo's own are the ones its page acts on. */
  models: readonly LlmInstalled[];
  failures: Readonly<Record<string, FileFailure>>;
  phone: boolean;
  /** The door of the right «Моделі» for a device that is not this PC (`useModelsDoor`). */
  door?: DoorState | undefined;
  /** The last refusal of a download, as one fact line; null at rest. */
  refusal: string | null;
  /** A download is on its way: «Встановити» waits. */
  busy: boolean;
  /** The installed id of the helper's active model while the helper is the studio's own: deleting its model's last quant leaves the assistant with none. */
  helperId: string | undefined;
  /** The assistant's file whatever answers it (`llm.local.active`): its model runs it. */
  active: string | undefined;
  /** The quant each model runs where it departs from the studio's own pick (`llm.local.quants`). */
  quants: Readonly<Record<string, string>>;
  /** The page opens on the model's settings (a menu's «Параметри»). */
  tune?: boolean;
  /** Sends one patch of a model's own values (the sliders'); null when it went through, else the refusal. */
  commit: (id: string, patch: LlmModelOverridesPatch) => Promise<Refusal | null>;
}>();
const emit = defineEmits<{
  back: [];
  download: [repo: string, path: string];
  cancel: [repo: string, path: string];
  /** «Відкрити теку»: the folder of the first quant that is here. */
  folder: [id: string | undefined];
}>();

const query = useLlmHubDetail(() => props.repo);
/** The repo as this PC has it (the studio matches a file placed by hand to a quant by name and size). */
const detail = query.data;
const ctx = computed(() => ({
  failures: props.failures,
  phone: props.phone,
  door: props.door,
  needsKey: detail.value?.needsKey,
  keyLocked: detail.value?.keyLocked,
}));
// the model's own values are settings: another device edits them while its right «Налаштування» is on
const paramsReadOnly = useSettingsReadOnly();
const deletion = useModelDelete();
const openKeys = useOpenSourceKeys();
/** The quants that are here, whatever put them there: the file's path in the repo → its installed id. */
const here = computed(() => filesHere(detail.value?.quants ?? []));
/** The repo's models on this PC, the biggest first, and the one «Параметри» and the status row are about: the one that answers the helper, else the biggest. A file placed by hand that the studio names as a quant (its hash, or its name and size) is the repo's too. */
const own = computed(() => modelsOf(props.models, props.repo, [...here.value.values()]));
/** The status row's «Видалити» over the quants that are here (what `llm.delete` takes), whoever placed them. */
const { rights } = useRepoDelete(deletion, 'llm', { here: () => here.value });
/** The quants of the model this page is (the files that came from its repo; one placed by hand is a model of its own), and the one it runs. */
const quantsOfRepo = computed(() => quantsOfModel(props.models, props.repo));
const chosen = computed(() =>
  chosenQuantOf(quantsOfRepo.value, props.quants[props.repo], props.active),
);
/** The model is the one the assistant runs: a pick moves the assistant too, and deleting its last quant leaves the assistant with none. */
const isAssistant = computed(() => quantsOfRepo.value.some((one) => one.id === props.active));
/** What deleting the quants `ids` does to the model's choice. */
const fateOf = (ids: Iterable<string>) =>
  quantFate(
    quantsOfRepo.value,
    chosen.value,
    new Set(ids),
    quantsOfRepo.value.some((one) => one.id === props.helperId),
  );
/** The path in the repo of the installed id `id`. */
const pathOf = (id: string | undefined): string | undefined =>
  [...here.value].find(([, name]) => name === id)?.[0];
/** The rows that are a choice: the model's own quants that are here, while there are two to choose from and this device may change the settings. */
const quantPick = computed(() => {
  const choosable = !paramsReadOnly.value && quantsOfRepo.value.length > 1;
  return {
    chosen: pathOf(chosen.value?.id),
    pickable: new Set(choosable ? quantsOfRepo.value.flatMap((one) => pathOf(one.id) ?? []) : []),
  };
});
const aimed = computed(
  () => own.value.find((model) => model.id === props.helperId) ?? own.value[0],
);
/** The card the list draws for this repo, with its slot: the status row reads what the slot says (the running word, the quant it acts on). */
const listed = computed(() =>
  detail.value === undefined
    ? undefined
    : llmCard(detail.value, ctx.value, fitReading(detail.value)),
);
/** The card as the page shows it (no button: the status row says what the button did and the size), with its marks and tags. */
const row = computed(() => (listed.value === undefined ? undefined : pageRow(listed.value)));
/** The status row in the state the repo is in: what the quants and projectors here take on disk, or what a download fetches and how it goes. */
const { stateRow, actOnCard, send } = useHubStatusRow({
  listed: () => listed.value,
  bytes: () =>
    here.value.size === 0
      ? null
      : bytesHere([...(detail.value?.quants ?? []), ...(detail.value?.projectors ?? [])]),
  phone: () => props.phone,
  door: () => props.door,
  ...rights,
  send: sendThrough(emit, () => props.repo),
});
/** The vision files that are here: the file's path in the repo → its installed id. */
const visionHere = computed(
  () =>
    new Map(
      (detail.value?.projectors ?? []).flatMap((file) =>
        file.state.state === 'present' ? [[file.path, file.state.name] as const] : [],
      ),
    ) as ReadonlyMap<string, string>,
);
/**
 * A file's line with its «Показати в теці» (the PC) and «Видалити» (while the file is here, whoever placed it, and the door is there): its id by `names`; a quant's trash
 * (`quant`) says what its delete does to the model's choice.
 */
const withRemove = (
  file: HubFileRow,
  names: ReadonlyMap<string, string>,
  quant = false,
): HubFileRow => {
  const name = names.get(file.path);
  return name === undefined
    ? file
    : {
        ...file,
        ...(props.phone ? {} : { reveal: true }),
        ...(actsShown(props)
          ? {
              remove: {
                blocked: refusedBy(props) ?? deletion.block('llm', name),
                hint: quant ? fateHint(fateOf([name])) : undefined,
              },
            }
          : {}),
      };
};
/** The groups of file lines: «Кванти» always, «Зір» only when the model has projectors. */
const groups = computed<HubFileGroup[]>(() => {
  const one = detail.value;
  if (one === undefined) {
    return [];
  }
  // a choice only where there is something to choose: two projectors or more
  const pick =
    one.projectors.length > 1
      ? {
          running: aimed.value?.projector?.name,
          pickable: !props.phone && aimed.value !== undefined,
        }
      : undefined;
  const projectors = projectorRows(one.repo, one.projectors, ctx.value, pick);
  return [
    {
      key: 'quants',
      title: t().quants,
      count: one.quantCount,
      prefix: 'llm',
      files: quantRows(
        one.repo,
        one.quants,
        { ...ctx.value, pick: quantPick.value },
        fitReading(one),
      ).map((file) => withRemove(file, here.value, true)),
    },
    ...(projectors.length > 0
      ? [
          {
            key: 'vision',
            title: t().vision,
            prefix: 'llm-projector',
            files: projectors.map((file) => withRemove(file, visionHere.value)),
          },
        ]
      : []),
  ];
});
const helperChoice = useHelperChoice();
/**
 * A press on a quant that is here: the model runs it from the next call (`llm.local.quants`, only a departure from the studio's own pick is stored), and so does the assistant
 * while the model is its (`llm.local.active`, in the same change). Nothing loads; the toast says when it takes effect, a refusal leaves the choice where it was.
 */
async function pickQuant(path: string): Promise<void> {
  const id = here.value.get(path);
  if (id === undefined || id === chosen.value?.id) {
    return;
  }
  const stored = storedQuantOf(quantsOfRepo.value, id);
  const refusal = await helperChoice.commit(
    {
      local: {
        quants: { [props.repo]: stored ?? null },
        ...(isAssistant.value ? { active: id } : {}),
      },
    },
    t().quantChanged,
  );
  showToast(refusal === null ? { text: NEXT_TASK } : { text: t().quantNotSaved, failed: true });
}
/** A press on a row of «Кванти» or «Зір». */
function pickFile(group: string, path: string): void {
  if (group === 'vision') {
    pickProjector(path);
  } else {
    void pickQuant(path);
  }
}
/**
 * A press on a projector: it is the one every model of the repo that is here runs with (`llm.local.models`, the file name); the studio's own
 * pick (the crown) forgets the choice, «Авто». A model already holding the value is left alone.
 */
function pickProjector(path: string): void {
  const name = fileNameOf(path);
  const ours = detail.value?.projectors.find((file) => file.recommended === true);
  const value = ours !== undefined && fileNameOf(ours.path) === name ? null : name;
  for (const model of own.value) {
    if (model.overrides.projector !== (value ?? undefined)) {
      void props.commit(model.id, { projector: value });
    }
  }
}
/** A download of a projector also makes it the one the repo's models run with: it takes the place once it is here. A quant's download picks nothing. */
function fetchFile(group: string, path: string): void {
  if (group === 'vision') {
    pickProjector(path);
  }
  send(path, false);
}
/** «Видалити» of a line: a vision file goes alone, after one ask naming the quants that pair it, which lose their vision (the status line says which); a quant goes with its projector unless another quant pairs it. */
const removeFile = (group: string, path: string): void => {
  void (group === 'vision'
    ? removeVision(
        deletion,
        visionHere.value,
        path,
        detail.value?.projectors.find((file) => file.path === path)?.usedBy,
      )
    : removeQuant(path));
};
/** «Видалити» of a quant's line: one file, the toast saying where the model's choice went when it moved. */
async function removeQuant(path: string): Promise<boolean> {
  const id = here.value.get(path);
  if (id === undefined) {
    return false;
  }
  const text = fateToast(fateOf([id]));
  return deletion.remove('llm', [id], { file: true, ...(text === undefined ? {} : { text }) });
}
/** The status row's «Видалити»: every quant of the repo that is here, the assistant left with none when it ran one. */
function removeAll(): void {
  const ids = [...here.value.values()];
  const text = fateToast(fateOf(ids));
  void deletion.remove('llm', ids, text === undefined ? {} : { text });
}
/** «Показати в теці» of a line: the file by its installed id. */
const revealFile = (group: string, path: string): void => {
  const id = (group === 'vision' ? visionHere.value : here.value).get(path);
  if (id !== undefined) {
    void deletion.reveal({ kind: 'llm', id });
  }
};
const card = useHubCard(() => props.repo, query, { facts: detailFacts, gap: detailGap });
/** A quant of the repo is a file the user placed: the status row says it with an icon. */
const placed = computed(() => own.value.some((model) => !isDownloaded(model)));
/** The sliders' patch goes to the model the section is about. */
function setParams(patch: LlmModelOverrides): Promise<Refusal | null> {
  return aimed.value === undefined ? Promise.resolve(null) : props.commit(aimed.value.id, patch);
}
</script>

<template>
  <c-hub-detail
    class="c-llm-hub-detail"
    test-prefix="llm"
    icon="llm"
    :repo="repo"
    :refusal="refusal"
    v-bind="card"
    :stats="row?.stats"
    :provider="row?.provider"
    :marks="row?.marks"
    :row="stateRow"
    :placed="placed"
    :open-settings="tune"
    :busy="busy"
    :needs-key="detail?.needsKey"
    :can-add-key="!phone"
    @back="emit('back')"
    @install="actOnCard(false)"
    @cancel="actOnCard(true)"
    @folder="emit('folder', [...here.values()][0])"
    @add-key="(name) => void openKeys(name)"
    @remove="removeAll"
  >
    <template v-if="row !== undefined" #card>
      <c-catalog-card still test-prefix="llm" v-bind="stillCard(row)" thumb-icon="llm" />
    </template>
    <c-hub-downloads
      test-prefix="llm"
      :groups="groups"
      @download="fetchFile"
      @cancel="(_group, path) => send(path, true)"
      @remove="removeFile"
      @reveal="revealFile"
      @pick="pickFile"
    />
    <c-delete-asks :asks="deletion" />
    <template v-if="aimed !== undefined" #settings>
      <c-hub-section :title="t().tabs.params">
        <c-llm-params :key="aimed.id" :model="aimed" :phone="paramsReadOnly" :commit="setParams" />
      </c-hub-section>
    </template>
  </c-hub-detail>
</template>

<style lang="sass" scoped>
// the page fills the section, so its wait stands in the page's centre
.c-llm-hub-detail
  flex: 1
</style>
