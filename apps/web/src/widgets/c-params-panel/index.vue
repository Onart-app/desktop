<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';

import { promptOptional, quotesEachCall } from '@onart/contracts';

import { costViewOf } from '../../entities/cloud/index.ts';
import { maskRunsDefaults, useFrameStore } from '../../entities/frame/index.ts';
import { useModelDownloads } from '../../entities/downloads/index.ts';
import {
  helperOutOf,
  modelDownloadPercent,
  modelHintOf,
  useMemoryStatus,
} from '../../entities/memory/index.ts';
import { missingFilesText } from '../../entities/model-files/index.ts';
import { useRemoteRights, useSettings } from '../../entities/settings/index.ts';
import {
  detailOnlyOf,
  needsPicture,
  nothingWritten,
  panelSummary,
  provideComposer,
  takesReferences,
  useDraftStore,
  useGenerate,
  useInstallModel,
  useDescribeFrame,
  generateGateOf,
  useForgetEndedSession,
  useFillPanel,
  useIntake,
  usePanelMemoryModels,
  useReadiness,
  returnToTile,
  questionText,
} from '../../features/compose/index.ts';
import { useRefine } from '../../features/frame-actions/index.ts';
import { useSettingsNav } from '../../features/settings-nav/index.ts';
import { useShellStore } from '../../features/shell-layout/index.ts';
import { useWindowDoor } from '../../features/window-door/index.ts';
import { useBackendLost } from '../../shared/api/index.ts';
import { w } from '../../shared/i18n/index.ts';
import {
  formatGb,
  formatPercent,
  formatSeconds,
  isLoopbackHost,
  isPhone,
  shortcutKeys,
} from '../../shared/lib/index.ts';
import {
  CButton,
  CConfirm,
  CDivider,
  CDropZone,
  CIcon,
  CKbd,
  CTooltip,
  showToast,
  toastEngineMissing,
} from '../../shared/ui/index.ts';
import CFormatCells from './c-format-cells/index.vue';
import CCorrectionRow from './c-correction-row/index.vue';
import CLoraRow from './c-lora-row/index.vue';
import CModelCells from './c-model-cells/index.vue';
import CMoreSection from './c-more-section/index.vue';
import CParamsHeader from './c-params-header/index.vue';
import CPromptFields from './c-prompt-fields/index.vue';
import CImageInputs from './c-image-inputs/index.vue';
import CRefsZone from './c-refs-zone/index.vue';
import CSizeCells from './c-size-cells/index.vue';
import CStrengthCell from './c-strength-cell/index.vue';
import CDetailCell from './c-detail-cell/index.vue';
import { useOpenModelCatalog } from './open-catalog.ts';
import { notePanelKey, panelKey } from './panel-keys.ts';

import type { MaskRef } from '../../entities/frame/index.ts';
import type { GenerateOutcome } from '../../features/compose/index.ts';
import type { FrameId, LayoutBoxes, ModelId } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/** The shortcut hint on the primary button, kept out of the template. */
const GENERATE_KEYS = shortcutKeys('generate.run');
/**
 * The parameters panel: the studio's right panel, built only
 * from `models.list`, `profiles.list`, `presets.list` and `loras.list` — a new model needs no code here.
 * Top to bottom: the profile header (name, rename, menu), «Модель | Асистент», the «LoRA» row, the references, the saved
 * prompts and the prompt, the negative, «Формат | Кількість», «Ширина | Висота» and «Детальніше» (steps, strength, seed, sampler);
 * the foot — the «Задум» block over the bar of the assistant's square and «Згенерувати» — is pinned to the bottom. It wears `data-toast-clear`: the toasts stand clear of it. The panel owns the composer (`provideComposer`)
 * and takes the gallery's frame intents (`ref`, `prompt`, `edit`, `masked`). Keys (`panel-keys.ts`): Ctrl+Enter generates
 * from anywhere, Alt+1…9 switches profiles, Ctrl+S saves the prompt (or the negative, when the focus is in it)
 * from anywhere too — it also stops the browser's «Save page» — and Ctrl+K corrects (focus inside the panel).
 * A prompt with `{a|b}` groups is a matrix: the button says the frames in all (combinations × count); past a request's 64 the press asks once with the count («Буде N кадрів. Запустити?», `c-confirm`) and sends nothing before «Запустити»; that question is the only limit. On a phone an accepted request switches to the «Галерея» tab, where its pending tiles stand. While a part of
 * the chosen model is not in memory the button's tooltip says «Модель не завантажена в памʼять» («Модель завантажується» while it
 * loads); nothing else on the button changes. It is disabled, with the reason in the tooltip, while it cannot
 * start (`generateGateOf`: the backend is lost, no project, the engine installs, and off the PC a missing engine or model file); on the PC those
 * two keep a press that offers the download. With no image model installed the press opens the «Моделі зображень» catalog (`no-model`). Ctrl+Enter still reaches `submit` and says the same cause in a toast.
 * The parent places it and gives it a height.
 */
const composer = provideComposer();
const draft = useDraftStore();
const generator = useGenerate(composer);
const actQuestion = computed(() => questionText(generator.question.frames.value));
// a model that takes no references has no zone for them (as one without LoRAs has no LoRA row); circles already in the draft keep theirs until the model changes
const refsShown = computed(
  () =>
    composer.info.value === undefined ||
    takesReferences(composer.info.value) ||
    draft.refs.length > 0,
);
const readiness = useReadiness(composer);
const intake = useIntake(composer);
// an agent's `window fill` reaches the open panel through this seat
const { fill: fillPanel } = useFillPanel(composer);
const windowDoor = useWindowDoor();
useForgetEndedSession();
const settings = useSettingsNav();
const openModelCatalog = useOpenModelCatalog();
// what only the PC may do follows the device, never the window's width: another device gets the facts without these buttons
const onPc = isLoopbackHost(window.location.hostname);
// another device generates while the right «Генерувати й правити кадри» is on (the server refuses it otherwise)
const rights = useRemoteRights();
// a failed helper call whose fix is in the «Асистент» section carries a button to it (the section changes nothing from another device)
const openLlm = onPc
  ? () => {
      settings.open('other', 'llm');
    }
  : undefined;
const frames = useFrameStore();
const shell = useShellStore();

// the memory pill polls this same reading; the panel only reads it for the button's tooltip
const memory = useMemoryStatus(
  computed<number | false>(() => false),
  usePanelMemoryModels(),
);
// ✦ «Промт із зображення» asks the same reading whether the helper is out of memory
const helperOut = computed(() =>
  helperOutOf(memory.data.value?.parts.find((part) => part.role === 'llm')),
);
const { describeFrame } = useDescribeFrame(openLlm, () => helperOut.value);
const refine = useRefine();
// the backend does not answer (the event stream is trying to come back): nothing can be sent, and the button says why
const lost = useBackendLost();
// the model's files on the download chain: the cell says the same percent
const fetching = useModelDownloads(() => draft.modelId ?? undefined);
const fetchingText = computed(() => {
  const percent = modelDownloadPercent(fetching.value);
  return percent === null ? null : t().filesDownloading(formatPercent(percent));
});
const pictureNeeded = computed(
  () => composer.info.value !== undefined && needsPicture(composer.info.value, draft.refs.length),
);
// what a frame on another server costs: the price of the model times the frame on screen and the count, against the month's limit
const settingsRead = useSettings();
const cost = computed(() =>
  costViewOf(composer.info.value?.remote !== undefined, {
    price: composer.info.value?.remote?.price,
    frame:
      generator.eta.value.frame === undefined
        ? undefined
        : { ...generator.eta.value.frame, refs: draft.refs, params: draft.params },
    sizes: composer.info.value?.remote?.sizes,
    count: generator.eta.value.count,
    cloud: settingsRead.data.value?.cloud,
    quoted: quotesEachCall(composer.info.value?.remote?.provider ?? ''),
  }),
);
// whether the button takes a press and what its tooltip says: one view function, the causes in the order it words them
const gate = computed(() =>
  generateGateOf({
    credit: cost.value?.state ?? null,
    lost: lost.value,
    ready: generator.ready.value,
    away: composer.away.value,
    needsPicture: pictureNeeded.value,
    fetching: fetchingText.value,
    readiness: readiness.value,
    modelHint: modelHintOf(memory.data.value, draft.modelId),
    borrowed: generator.borrowed.value,
    onPc,
    held: rights.door('generate').reason ?? null,
  }),
);
const generateButton = ref<{ $el?: HTMLElement } | null>(null);
const generateTarget = computed(() => generateButton.value?.$el ?? null);

const fields = ref<InstanceType<typeof CPromptFields> | null>(null);
const foot = ref<InstanceType<typeof CCorrectionRow> | null>(null);
const shake = ref(false);
/** «Згенерувати» waits for what it was promised to send after: the prompts the assistant writes, or the files of the model that are being fetched. */
const waiting = ref(false);
/**
 * Nothing to send yet: no prompt and no «Задум», in a mode that needs a prompt. The button stands grey; a press still tells why. A mode
 * whose prompt is optional (a style or a reference alone) sends with none, so the button stays live, and a detail-only pass (painted detail areas on
 * the base, no edit area) asks no prompt at all, and nor does a mask with remove or fix areas, which run their kind's default.
 */
const idle = computed(
  () =>
    draft.prompt.trim() === '' &&
    draft.idea.trim() === '' &&
    !promptOptional(composer.mode.value?.mode) &&
    detailOnlyOf(draft) === null &&
    !(draft.mask != null && maskRunsDefaults(draft.mask)),
);
/** The grey button says why in its tooltip: nothing is written to draw from. */
const idleHint = computed(() => (idle.value && generator.ready.value ? nothingWritten() : ''));
// the button's tooltip: why it is grey, what stops it, then what a remote model's frames cost and what the month has spent
const generateHint = computed(() =>
  [idleHint.value, gate.value.hint, ...(cost.value?.lines ?? [])]
    .filter((line) => line !== '')
    .join(' · '),
);
/** The grey look: nothing to send, or a model that needs a picture the draft lacks (a press still tells why), or no project to send to (the button is disabled then, which is grey too). */
const idleLook = computed(() => (idle.value || pictureNeeded.value) && generator.ready.value);
/** The button is white: its line and keycap take the dark ink. Grey (nothing to send, or disabled) they take the surface's own, or they vanish. */
const onWhite = computed(() => !idleLook.value && !gate.value.disabled);

const installModel = useInstallModel();

/**
 * «Встановити <модель> (NGB) і згенерувати»: fetches the files the model lacks, and when they are in, sends the frame again from the panel
 * as it stands. A file that did not arrive is refused again in its own words.
 */
async function installAndSend(): Promise<void> {
  if (draft.modelId === null || waiting.value) {
    return;
  }
  waiting.value = true;
  try {
    if (await installModel(draft.modelId)) {
      settle(await generator.generate());
    }
  } finally {
    waiting.value = false;
  }
}

/**
 * The refusal for lack of a model file. Nothing was sent: the toast offers to install what the model lacks and send the frame at once (from the
 * PC only; another device gets the same fact and «Лише з ПК»). When only part of a matrix went, the frames made stay made and the offer is the
 * way to «Моделі зображень», where the files are, so the matrix is not sent twice. When every missing file is one of his own («Файл зник із теки») there is
 * nothing to install: the toast is the fact alone, on any device.
 */
function modelFilesToast(partial: boolean): void {
  const local = generator.local.value;
  const text = missingFilesText(
    generator.missing.value,
    partial ? generator.progress.value : undefined,
    local,
  );
  if (local && !partial) {
    showToast({ text });
    return;
  }
  if (!onPc) {
    showToast({ text: w().common.withPcOnly(text) });
    return;
  }
  const lacking = readiness.value.kind === 'files-missing' ? readiness.value.bytes : null;
  showToast({
    text,
    action: partial
      ? {
          label: w().common.sectionImageModels,
          run: () => {
            settings.open('other', 'models');
          },
        }
      : {
          label: w().common.installAndGenerate(
            composer.info.value?.name ?? '',
            lacking === null ? undefined : formatGb(lacking),
          ),
          run: () => void installAndSend(),
        },
  });
}

/**
 * Nothing to send. With no prompt written the toast says so and the prompt takes the focus (the words are the feedback, so the button does not shake
 * as well); with a prompt, a picture is what is missing: the button shakes and the tooltip and the zone say so.
 */
function refuseEmpty(): void {
  if (draft.prompt.trim() === '') {
    showToast({ text: nothingWritten() });
    draft.focusPrompt();
    return;
  }
  shake.value = true;
  if (!pictureNeeded.value) {
    draft.focusPrompt();
  }
}

/** What the panel does after a send: the phone shows the gallery, the rest are the words of a refusal. */
function settle(outcome: GenerateOutcome): void {
  if (outcome === 'partial') {
    // a missing model file stopped a matrix after some of it went: the frames are made, and the user reads both facts
    modelFilesToast(true);
  }
  if ((outcome === 'sent' || outcome === 'partial') && isPhone()) {
    // the new frames show in the gallery as pending tiles
    shell.tab = 'gallery';
  } else if (outcome === 'empty') {
    refuseEmpty();
  } else if (outcome === 'no-engine') {
    // nothing was sent; the engine's download is a press away (the PC's), in the first run's engine step
    toastEngineMissing();
  } else if (outcome === 'no-model') {
    // nothing was sent: no image model is installed, and the way to one is the catalog (the PC's)
    if (onPc) {
      void openModelCatalog();
    } else {
      showToast({ text: w().common.withPcOnly(w().common.chooseModel) });
    }
  } else if (outcome === 'engine-installing') {
    showToast({ text: w().web.shared.lib.engineWords.engineInstalling });
  } else if (outcome === 'no-project') {
    // nothing was sent: the button is disabled in a view with no project, but Ctrl+Enter still reaches here
    showToast({ text: w().web.shared.lib.engineWords.noProject });
  } else if (outcome === 'model-files') {
    modelFilesToast(false);
  }
}
/**
 * «Згенерувати»: the prompts as they stand. With empty prompts and a «Задум» it waits for the assistant to write them, then puts the frame in the
 * queue at once; if the assistant wrote nothing, nothing is sent.
 */
async function submit(): Promise<void> {
  if (waiting.value) {
    // the button is lit and busy: a second press (or Ctrl+Enter) while the assistant writes or the files come in sends nothing more
    return;
  }
  if (lost.value) {
    // Ctrl+Enter still reaches here while the button is disabled
    showToast({ text: w().common.backendLost });
    return;
  }
  if (readiness.value.kind === 'no-model') {
    // no model to write for: the assistant is not called, and the press goes where a model comes from
    settle('no-model');
    return;
  }
  if (draft.prompt.trim() === '' && draft.idea.trim() !== '' && detailOnlyOf(draft) === null) {
    // a detail-only pass redraws with the frame's own prompt: the assistant is not asked to write one
    waiting.value = true;
    try {
      if ((await foot.value?.correct()) !== true) {
        return;
      }
    } finally {
      waiting.value = false;
    }
  }
  if (draft.mask == null) {
    settle(await generator.generate());
    return;
  }
  // painted areas may first have the assistant write their prompts (each kind's route): the button stays busy until the press is sent
  waiting.value = true;
  try {
    settle(await generator.generate());
  } finally {
    waiting.value = false;
  }
}

/**
 * Ctrl+Enter: sends like the button, and the focus stays where the keys were typing: whatever the send re-draws (the pending tile, the
 * seed field, a toast) does not take it from a field of the panel.
 */
async function submitFromKey(): Promise<void> {
  const held = document.activeElement;
  await submit();
  if (
    held instanceof HTMLElement &&
    held.isConnected &&
    held.closest('.c-params-panel') !== null &&
    document.activeElement !== held
  ) {
    held.focus({ preventScroll: true });
  }
}

/** «Згенерувати ще раз», from the menu, the bar, the preview or frames dropped on the button: the panel only sends and answers. */
async function rerun(ids: readonly FrameId[]): Promise<void> {
  settle(await generator.rerun(ids));
}

/** «Деталізувати» of a picture from outside: the panel's model and prompt field are its request; a cache hit opens the frame. */
async function refineOwn(id: FrameId): Promise<void> {
  const outcome = await refine(id, {
    modelId: draft.modelId,
    prompt: draft.prompt,
    style: draft.style,
  });
  if (outcome.kind === 'existing') {
    frames.emit({ kind: 'open', id: outcome.id });
  }
}

/**
 * «Правити», and «Правити ділянку» once the viewer confirmed a painted area (`mask`): on a phone the panel is a tab, shown first so the base
 * lands where the user sees it and the prompt can take focus. `name` is the frame's, said in the area's toast.
 */
async function edit(
  id: FrameId,
  mask?: MaskRef,
  name?: string,
  boxes?: LayoutBoxes,
): Promise<void> {
  if (isPhone()) {
    shell.tab = 'params';
    await nextTick();
  }
  await intake.editFrame(id, { mask, name, boxes });
}

/** «Той самий кадр на іншій моделі»: the frame's request goes out at once on the picked model, with the frame's seed, project and thread; the draft stays as it is. */
async function onModel(id: FrameId, model: ModelId): Promise<void> {
  settle(await generator.otherModel(id, model));
}

/** Ctrl+K: only with the focus inside the panel, where the correction row is. */
function onPanelKeydown(event: KeyboardEvent): void {
  const key = panelKey(event);
  if (key?.kind === 'correct') {
    notePanelKey(event, key);
    event.preventDefault();
    void foot.value?.correct();
  } else if (key?.kind === 'frame' && !event.defaultPrevented && !inLayer(event.target)) {
    // T or E sent the focus here: Esc brings it back to the frame, once, and only when nothing under it took the key
    if (returnToTile()) {
      notePanelKey(event, key);
      event.preventDefault();
      event.stopPropagation();
    }
  }
}

/** A layer on top (the preview, a menu, a popover) owns the keys under it: Ctrl+S there only stops the browser. */
const inLayer = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('[role="dialog"], [role="menu"]') !== null;

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented) {
    return;
  }
  const key = panelKey(event);
  if (key?.kind === 'profile') {
    notePanelKey(event, key);
    event.preventDefault();
    composer.selectProfileAt(key.index);
  } else if (key?.kind === 'generate') {
    notePanelKey(event, key);
    event.preventDefault();
    void submitFromKey();
  } else if (key?.kind === 'save') {
    // the browser's «Save page» never opens, in the panel or outside it
    event.preventDefault();
    if (!inLayer(event.target)) {
      notePanelKey(event, key);
      fields.value?.saveChip(event.target);
    }
  }
}

let stopIntents: (() => void) | undefined;
let unseat: (() => void) | undefined;
onMounted(() => {
  window.addEventListener('keydown', onWindowKeydown);
  unseat = windowDoor.seat({ fill: fillPanel, summary: () => panelSummary(composer, draft) });
  stopIntents = frames.onIntent((intent) => {
    if (intent.kind === 'ref') {
      intake.addFrames(intent.ids);
    } else if (intent.kind === 'prompt') {
      void intake.promptFromFrame(intent.id);
    } else if (intent.kind === 'params') {
      void intake.paramsFromFrame(intent.id);
    } else if (intent.kind === 'on-model') {
      void onModel(intent.id, intent.model);
    } else if (intent.kind === 'describe') {
      void describeFrame(intent.id);
    } else if (intent.kind === 'variants') {
      void rerun(intent.ids);
    } else if (intent.kind === 'detail') {
      void refineOwn(intent.id);
    } else if (intent.kind === 'edit') {
      void edit(intent.id);
    } else if (intent.kind === 'masked') {
      void edit(intent.id, intent.mask ?? undefined, intent.name, intent.boxes ?? []);
    } else if (intent.kind === 'install-model') {
      void installAndSend();
    }
  });
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydown);
  stopIntents?.();
  unseat?.();
});
</script>

<template>
  <section class="c-params-panel" :aria-label="t().title" @keydown="onPanelKeydown">
    <!-- a profile is a model's: with none installed there is nothing to name or save -->
    <c-params-header v-if="composer.models.value?.length !== 0" />
    <div class="c-params-panel__scroll" tabindex="-1">
      <p v-if="composer.loading.value" class="c-params-panel__note" data-testid="params-loading">
        {{ '…' }}
      </p>
      <div v-else-if="composer.failed.value" class="c-params-panel__error" role="alert">
        <p class="c-params-panel__note c-params-panel__note_danger">
          <c-icon class="c-params-panel__alert" name="alert" />
          {{ lost ? w().common.backendLost : t().modelsFailed }}
        </p>
        <button class="c-params-panel__retry" type="button" @click="composer.retry()">
          {{ w().web.entities.project.retry }}
        </button>
      </div>
      <template v-else>
        <c-model-cells />
        <c-lora-row />
        <c-divider variant="zone" />
        <div class="c-params-panel__texts">
          <template v-if="refsShown">
            <c-refs-zone />
            <c-strength-cell />
            <c-detail-cell />
            <c-divider />
          </template>
          <c-image-inputs />
          <c-prompt-fields ref="fields" />
        </div>
        <c-divider variant="zone" />
        <c-format-cells />
        <c-size-cells />
        <c-divider variant="zone" />
        <c-more-section />
      </template>
    </div>
    <c-correction-row ref="foot" class="c-params-panel__foot" data-toast-clear>
      <c-drop-zone
        class="c-params-panel__generate-zone"
        :accepts="['frame']"
        :label="w().web.features.frameActions.rows.variants"
        @frames="(ids) => void rerun(ids)"
      >
        <c-button
          ref="generateButton"
          class="c-params-panel__generate"
          :shake="shake"
          :idle="idleLook"
          :busy="waiting"
          :disabled="gate.disabled"
          data-testid="generate"
          @click="() => void submit()"
          @shake-end="shake = false"
        >
          <template v-if="generator.ready.value">
            <c-icon name="generate" />
            {{ draft.base ? w().common.change : w().common.generate }}
          </template>
          <template v-else>{{ t().chooseCollection }}</template>
          <template v-if="generator.ready.value" #aside>
            <span class="c-params-panel__eta">
              <span>{{ '×' }}{{ generator.eta.value.count }}</span>
              <span v-if="generator.eta.value.seconds !== null" class="c-params-panel__time">
                {{ '≈' }} {{ formatSeconds(generator.eta.value.seconds) }}
              </span>
              <span v-if="cost && cost.aside !== ''" class="c-params-panel__time">{{
                cost.aside
              }}</span>
            </span>
            <c-kbd class="c-params-panel__keys" :keys="GENERATE_KEYS" :light="onWhite" />
          </template>
        </c-button>
      </c-drop-zone>
      <c-tooltip :target="generateTarget" :text="generateHint" />
    </c-correction-row>
    <c-confirm
      v-model:open="generator.question.open.value"
      :title="actQuestion"
      :confirm-label="w().web.entities.memory.engine.start"
      :danger="false"
      @confirm="generator.question.confirm"
    />
  </section>
</template>

<style lang="sass" scoped>
// a mouse, whose scrollbar takes room (a touch screen's overlays the content)
@mixin with-mouse
  @media (hover: hover) and (pointer: fine)
    @content

.c-params-panel
  display: flex
  flex-direction: column
  min-height: 0
  // the parent paints the panel (and its edge hairline): this box only sets the context
  +surface-context(panel)

// the scrolling part is as high as its content and no higher (it shrinks first, in a short window): the rest of the panel is the «Задум»
.c-params-panel__scroll
  flex: 0 1 auto
  min-height: 0
  overflow-y: auto
  +phone
    flex: 1 1 auto
    // a row cut by the edge shows a sliver beside the foot's hairline, read as a double line: the last 16 px are clear and the 16 above them
    // fade, and the content ends 16 px short of the edge, so a row scrolled to the end stands whole in the clear
    padding-bottom: space(4)
    mask-image: linear-gradient(to bottom, black calc(100% - #{space(8)}), transparent calc(100% - #{space(4)}))
  // the body's right edge is the same with or without a bar (no jump when the panel starts to scroll): with a mouse
  // the stable gutter holds the bar and a section's right padding gives its 6 px back; a touch bar overlays
  --scroll-pad-end: #{space(4)}
  +with-mouse
    scrollbar-gutter: stable
    --scroll-pad-end: calc(#{space(4)} - #{size(scrollbar)})
  +custom-scroll

// the references, the prompt, the negative and the correction row share one padded block, split by inset hairlines
.c-params-panel__texts
  display: flex
  flex-direction: column
  gap: space(3)
  padding: space(4) var(--scroll-pad-end, #{space(4)}) space(4) space(4)

.c-params-panel__note
  padding: space(4)
  +text(label)

.c-params-panel__note_danger
  display: flex
  align-items: center
  gap: space(2)

.c-params-panel__alert
  +alert-icon

.c-params-panel__retry
  height: size(control-sm)
  margin: 0 space(1)
  padding: 0 space(3)
  +squircle(sm)
  +text(label, 1)
  +transition(background-color)
  +hover-layer

// the foot takes the height the scrolling part does not need, and keeps room for a few lines of the «Задум» when the window is short
$foot-min-h: calc(#{size(cell-min-h)} * 2 + #{size(generate)} + #{space(8)})

.c-params-panel__foot
  flex: 1 0 auto
  min-height: $foot-min-h

// the phone's foot is as high as its content, and the scrolling part takes the free height
.c-params-panel__foot
  +phone
    flex: none
    min-height: 0

// the drop zone around «Згенерувати» takes the bar beside the assistant's square
.c-params-panel__generate-zone
  flex: 1
  min-width: 0

.c-params-panel__generate
  width: 100%

// a keyboard hint means nothing on a touch screen
.c-params-panel__keys
  +phone
    display: none

.c-params-panel__eta
  display: inline-flex
  align-items: center
  gap: space(1)
  font-variant-numeric: tabular-nums
  font-weight: fw(regular)

// the count and the time take their own width: no estimate, no time and no room for one (the group stays centred and may move as they change)
.c-params-panel__time
  white-space: nowrap
</style>
