<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, onMounted, ref } from 'vue';

import { fileNameOf, isDownloaded, modelCard, overviewFacts } from '../../../entities/llm/index.ts';
import { useSettingsReadOnly } from '../../../entities/settings/index.ts';
import {
  CDeleteAsks,
  fateHint,
  fateToast,
  removeVision,
  useModelDelete,
} from '../../../features/model-delete/index.ts';
import {
  actsShown,
  formatFileSize,
  installedStatus,
  refusedBy,
  statusRow,
} from '../../../shared/lib/index.ts';
import {
  CCatalogCard,
  CHubFacts,
  CHubFiles,
  CHubInstalled,
  CPage,
  CPageGroup,
  CPageRow,
} from '../../../shared/ui/index.ts';
import CLlmParams from '../c-llm-params/index.vue';

import type { Refusal } from '../../../entities/llm/index.ts';
import type { QuantFate } from '../../../features/model-delete/index.ts';
import type { DoorState } from '../../../shared/lib/index.ts';
import type { HubFileRow, PageHeadSpec } from '../../../shared/ui/index.ts';
import type { LlmInstalled, LlmModelOverrides } from '@onart/contracts';
import type { ComponentPublicInstance } from 'vue';

/**
 * `<c-llm-card :model="model" :tab="tab" :phone="false" @back @tab :commit="commit" />` — the page of a model on this PC the hub does not list: a file placed by hand
 * (the page of a repo, with its quants and «Параметри», is `c-llm-hub-detail`), in place of the list: ← «Назад» [Esc] · the name, no tabs: the model's card (`c-catalog-card` `still`), the facts under it (the quant, the size, «зір», the
 * architecture, «до 262k контексту», «покладено вручну», «≈ 4,4GB VRAM» for the context set now, how it fits), the status row (`c-hub-installed`: ✓ «Встановлено» · the size on disk · «Налаштувати» ·
 * «Відкрити теку» … «Видалити»; the page picks no helper) and «Файли» — the model and its projector in 36 px rows, the id on hover. «Налаштувати» (pressed while `tab` is `params`) puts `c-llm-params` in place of «Файли», as on every model page. Focus goes to ← on open; the card
 * is `tabindex="-1"`, so a press on its text keeps the keys in the section. A damaged file keeps «Налаштувати» (the user may still set the context). A file here has «Показати в теці» (the PC) and «Видалити» on its line, a model he placed wears the hand after its name. The status row's «Видалити» (a text button;
 * whoever placed the file) deletes the model and its projector at once, the toast «Модель видалено» [Скасувати] brings them back, and the card closes (`removed`: the model is not in the list any more); on the helper's
 * active model (`activeLlm`) the trash says beforehand and the toast after that the assistant is left with no model. «Відкрити теку» is the PC's. Test ids: `llm-card`, `llm-configure`, `llm-installed-row`, `llm-folder`, `llm-delete`.
 */
const t = () => w().web.widgets.cSettingsLlm;
const props = defineProps<{
  model: LlmInstalled;
  tab: 'overview' | 'params';
  phone: boolean;
  /** The door of the right «Моделі» for a device that is not this PC (`useModelsDoor`): the delete follows it. */
  door?: DoorState | undefined;
  /** Sends one patch of the model's own values (the sliders'); null when it went through, else the refusal. */
  commit: (patch: LlmModelOverrides) => Promise<Refusal | null>;
  /** The installed id of the helper's active model while the helper is the studio's own: its delete leaves the assistant with none. */
  activeLlm: string | undefined;
}>();
const emit = defineEmits<{
  back: [];
  tab: [tab: 'overview' | 'params'];
  /** «Відкрити теку»: the model's folder. */
  folder: [];
  /** The model was deleted: the card has nothing to show. */
  removed: [];
}>();

const root = ref<ComponentPublicInstance | null>(null);
onMounted(() => {
  root.value?.$el.querySelector('[data-llm-back]')?.focus();
});

/** The card of «Огляд»: the model's own words (the hub does not list a file placed by hand, so the card is made from the file). No slot: the status row says the rest. */
const card = computed(() => ({
  ...modelCard(props.model),
  word: null,
  action: null,
  label: '',
  size: '',
}));
/** What the page says beyond the card's tags: where the file came from and what it asks of the memory. */
const facts = computed(() => overviewFacts(props.model));
/** The page's head: ← and the name with its marks and logo, then the link to the model's page. */
const head = computed<PageHeadSpec>(() => ({
  testPrefix: 'llm',
  title: props.model.name,
  url: props.model.origin?.url,
  marks: card.value.marks,
  provider: card.value.provider,
  phone: props.phone,
}));
const deletion = useModelDelete();
// the model's own values are settings: another device edits them while its right «Налаштування» is on
const paramsReadOnly = useSettingsReadOnly();
/** The status row: the model is here (the card is of an installed model), so it is the installed state; «Видалити» for the model whoever placed it. */
const stateRow = computed(() =>
  statusRow({
    installed: installedStatus(
      props.model.bytes + (props.model.projector?.bytes ?? 0),
      !props.phone,
    ),
    fetch: { size: '', word: null, action: null, running: false },
    removable: actsShown(props),
    blocked: refusedBy(props) ?? deletion.block('llm', props.model.id),
  }),
);
/** What the delete of the model does to the assistant: a file placed by hand is a model of its own, so the helper's is left with none. */
const fate = computed<QuantFate>(() => (props.activeLlm === props.model.id ? 'none' : null));

async function remove(): Promise<void> {
  const text = fateToast(fate.value);
  if (await deletion.remove('llm', [props.model.id], text === undefined ? {} : { text })) {
    emit('removed');
  }
}
/** The installed id of the model's projector (its file beside the model), or undefined for a text-only model. */
const projectorId = computed(() =>
  props.model.projector === undefined
    ? undefined
    : `${props.model.id.slice(0, props.model.id.lastIndexOf('/') + 1)}${props.model.projector.name}`,
);
/**
 * The trailing buttons of a file that is here (`id`; `hint`: what its delete does beyond deleting): «Показати в теці» on the PC, «Видалити» while the door is there;
 * a row with neither keeps no mark.
 */
function actsOf(id: string, hint?: string): Pick<HubFileRow, 'action' | 'reveal' | 'remove'> {
  const acts = {
    ...(props.phone ? {} : { reveal: true }),
    ...(actsShown(props)
      ? { remove: { blocked: refusedBy(props) ?? deletion.block('llm', id), hint } }
      : {}),
  };
  return { ...acts, action: Object.keys(acts).length > 0 ? 'installed' : null };
}
/** «Файли»: the model, then its projector (the helper's active file while its model is the helper's); the id (the path under the `llm` folder) is the hover. A model he placed wears the hand after its name. */
const files = computed<HubFileRow[]>(() => {
  const vision = projectorId.value;
  return [
    {
      path: props.model.id,
      name: fileNameOf(props.model.id),
      word: null,
      hint: undefined,
      size: formatFileSize(props.model.bytes),
      label: '',
      ...actsOf(props.model.id, fateHint(fate.value)),
      ...(isDownloaded(props.model) ? {} : { placed: true }),
    },
    ...(props.model.projector === undefined || vision === undefined
      ? []
      : [
          {
            path: props.model.projector.name,
            name: props.model.projector.name,
            word: null,
            hint: undefined,
            size: formatFileSize(props.model.projector.bytes),
            label: '',
            ...actsOf(vision),
          } satisfies HubFileRow,
        ]),
  ];
});
/** «Видалити» of a line: the model goes with its projector and the card closes; the projector goes alone (the quants that pair it lose their vision). */
function removeRow(path: string): void {
  if (path === props.model.id) {
    void remove();
  } else if (projectorId.value !== undefined) {
    void removeVision(deletion, new Map([[path, projectorId.value]]), path);
  }
}
/** «Показати в теці» of a line: Explorer opens with the file selected. */
function revealRow(path: string): void {
  const id = path === props.model.id ? props.model.id : projectorId.value;
  if (id !== undefined) {
    void deletion.reveal({ kind: 'llm', id });
  }
}
</script>

<template>
  <c-page
    ref="root"
    :head="head"
    tabindex="-1"
    data-testid="llm-card"
    :data-model="model.id"
    @back="emit('back')"
  >
    <c-page-row>
      <ul class="c-llm-card__card">
        <c-catalog-card
          still
          test-prefix="llm"
          :id="card.id"
          :name="card.name"
          :title="card.title"
          :marks="card.marks"
          :facts="card.facts"
          thumb-icon="llm"
        />
      </ul>
    </c-page-row>
    <c-hub-facts
      test-prefix="llm"
      :parts="facts"
      :marks="model.broken === true ? 1 : 0"
      :license="null"
    />
    <c-hub-installed
      test-prefix="llm"
      :row="stateRow"
      configurable
      :configuring="tab === 'params'"
      @folder="emit('folder')"
      @remove="() => void remove()"
      @configure="emit('tab', tab === 'params' ? 'overview' : 'params')"
    />
    <c-llm-params v-if="tab === 'params'" :model="model" :phone="paramsReadOnly" :commit="commit" />
    <c-page-group v-else :title="t().files">
      <c-hub-files test-prefix="llm" :files="files" @remove="removeRow" @reveal="revealRow" />
    </c-page-group>
    <c-delete-asks :asks="deletion" />
  </c-page>
</template>

<style lang="sass" scoped>
// the card's picture, facts and technical line stand in a grid of their own (the card has no box: its parts are items of its parent's grid)
.c-llm-card__card
  display: grid
  grid-template-areas: "thumb facts"
  grid-template-columns: size(hub-card-thumb) minmax(0, 1fr)
  align-content: center
  column-gap: space(3)
  row-gap: space(1)
  list-style: none

+container-below(panel, panel-narrow)
  .c-llm-card__card
    grid-template-columns: size(hub-thumb) minmax(0, 1fr)
    column-gap: space(2)
</style>
