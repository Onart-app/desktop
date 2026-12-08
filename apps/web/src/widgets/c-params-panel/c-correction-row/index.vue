<script setup lang="ts">
import { computed, ref } from 'vue';

import {
  beginHelperCall,
  endHelperCall,
  errorToast,
  helperBusy,
  helperCancelledText,
  helperCancelled,
  helperDepartedOf,
  helperLanguage,
  helperLoras,
  helperNote,
  helperPictures,
  helperSamplingOf,
  llmFix,
  llmFixIsPcOnly,
  missingWord,
  quiet,
  useAssistantGap,
  useComposer,
  useDraftStore,
  useHelperPhase,
  usePanelMemoryModels,
  nothingWritten,
  writerGateOf,
} from '../../../features/compose/index.ts';
import { helperPausedWord, useFrameStore } from '../../../entities/frame/index.ts';
import { useHelper } from '../../../entities/llm/index.ts';
import { CLOUD_SECTION } from '../../../entities/local-models/index.ts';
import { useProjectScope } from '../../../entities/project/index.ts';
import { useSettingsNav } from '../../../features/settings-nav/index.ts';
import {
  helperHintOf,
  helperOutOf,
  loadHelperAndRetry,
  useMemoryStatus,
} from '../../../entities/memory/index.ts';
import { useStudioApi } from '../../../shared/api/index.ts';
import { isLoopbackHost, recordAct, shortcutKeys, swapFlips } from '../../../shared/lib/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { CButton, CField, CIcon, CTooltip, showToast } from '../../../shared/ui/index.ts';

import type { PromptCorrection } from '@onart/contracts';
import type { AssistantGap } from '../../../features/compose/index.ts';
const t = () => w().web.widgets.cParamsPanel;

/** The most characters of the model's note a toast shows. */
const NOTE_MAX = 120;

/** Why the assistant's square stands close beside «Згенерувати» (`rig gaps` skips a box that wears it). */
const BAR_GAP_REASON =
  'the assistant’s square and the generate button are one bar: a square and the main button at the bar’s own gap, by design';

/** The items of a comma list, trimmed and lower-cased, without empty ones. */
const itemsOf = (list: string): Set<string> =>
  new Set(
    list
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item !== ''),
  );

/**
 * What a run did to the negative, counted by the code rather than told by the model (a
 * change at the end of a long list goes unseen): «Негатив: +2 −1», or «Негатив без змін».
 */
function negativeTail(before: string, after: string): string {
  const was = itemsOf(before);
  const now = itemsOf(after);
  const added = [...now].filter((item) => !was.has(item)).length;
  const removed = [...was].filter((item) => !now.has(item)).length;
  if (added === 0 && removed === 0) {
    return t().helper.negativeSame;
  }
  const parts = [added > 0 ? `+${String(added)}` : '', removed > 0 ? `−${String(removed)}` : ''];
  return t().helper.negativeTail(parts.filter((part) => part !== '').join(' '));
}

/**
 * The foot of the panel («Асистент промту»): the «Задум» block — one textarea that takes all the panel's free height, a full-width
 * line on its top and a lighter surface that runs on under the bar — and the bar: the square button of the assistant, then the slot that holds «Згенерувати» (the
 * panel's). The square is grey while the «Задум» is empty and white with text in it; it only writes the prompts. «Згенерувати» with empty prompts and a «Задум» waits for
 * `correct()` (it tells whether the prompts were written) and then sends. Without an assistant to answer (no model, or the other server says nothing) the field stands grey and the
 * square is the door to the «Асистент» section (the PC; another device gets «Лише з ПК»). An empty prompt
 * means "write one from this" («Задум»); a prompt with text means "edit it as told",
 * an empty field improves. The negative goes along exactly while it is open (`supports.negative &&
 * negativeOn`): empty it is written, with text it is edited, closed it is never sent and never touched.
 * A press (or Enter, or `correct()` for Ctrl+K) calls `prompt.correct`; the prompt is always applied, the
 * negative only when it was sent and the answer carries one. A success toasts the model's own note on what
 * it did (feedback from the model) and, when the negative went along, the change the
 * code counted in it («Негатив: +2 −1», «Негатив без змін»), with «Скасувати»; the run is a row of the history
 * (the one undo, there is no button of the row's own). If the user edits the prompt or
 * the sent negative while the call runs, the answer is dropped (a toast); if the user closes the negative
 * meanwhile, the prompt is applied and the negative left alone. The language model has one job at a time
 * (`draft.helperBusy`): the square shows busy while this call or «Промт із зображення» runs, and a call during
 * the other one toasts «Асистент зайнятий». The square refuses a press it knows would fail (`writerGateOf`): while the model works, and with nothing written, saying why in its tooltip («Напишіть, що намалювати»); off the PC with no assistant it says «Лише з ПК». Keys (Enter, Ctrl+K) still reach `correct` and toast the same cause. The call is a task of the GPU queue (the SPA picks its id, `draft.helperTaskId`): the square's tooltip tells
 * where it stands («Асистент чекає GPU», «Асистент чекає: пауза» while the queue is paused: the call runs again on resume; running, the pencil breathes: «Асистент пише промт», «Асистент читає кадр» for a frame
 * being read) — with no keycaps while busy. It stays focusable (`aria-disabled`, not `disabled`) so its tooltip still tells the state. When the user
 * takes the call off the queue it answers `CANCELLED`: nothing is applied, the instruction stays, the toast says
 * «Запит до асистента знято». The draft's model and LoRAs go with the call when it has any (`helperLoras`): the
 * studio adds each LoRA's trigger words and card notes to what the model reads. The helper's sampling values the user
 * moved in «Детальніше» → «Асистент» (`helperSamplingOf`) ride the call too, and so do the request's pictures in the mode's order
 * (`helperPictures`): the model sees them when the switch of the mode in «Промти» is on.
 */
const draft = useDraftStore();
const scope = useProjectScope();
const composer = useComposer();
const { client } = useStudioApi();
const settings = useSettingsNav();

const frames = useFrameStore();
const phase = useHelperPhase();

const field = ref<InstanceType<typeof CField> | null>(null);
const writer = ref<InstanceType<typeof CButton> | null>(null);
const writerTarget = computed(() => writer.value?.$el ?? null);
const helperCell = useHelper();
// the PC alone can reach the section where an assistant is set up
const onPc = isLoopbackHost(window.location.hostname);
/** Nothing to answer: the assistant has no model to run, or the other server lists none. Said only once the settings have arrived. */
const noAssistant = computed(
  () => helperCell.saved.value !== null && helperCell.cell.value.empty !== null,
);
/** Why the assistant cannot answer now (a start that failed, no model, no engine, out of memory by hand), read once for the press. */
const gap = useAssistantGap();
/** The «Задум» as it stands: the square is white with text in it. */
const hasIdea = computed(() => draft.idea.trim() !== '');

const negativeOpen = computed(
  () => composer.info.value?.supports.negative === true && draft.negativeOn,
);
const creating = computed(() => draft.prompt.trim() === '');
// the helper's part in memory: the square's words follow it. The memory pill polls this same reading.
const memory = useMemoryStatus(
  computed<number | false>(() => false),
  usePanelMemoryModels(),
);
const helperPart = computed(() => memory.data.value?.parts.find((part) => part.role === 'llm'));
/** The reading says the helper is out of memory and loads only by hand: a call would be refused, so none is sent; loaded or unknown (no reading yet, an «Автоматично» type, a load running) calls. */
const helperOut = computed(() => helperOutOf(helperPart.value));
const label = computed(() => {
  // the control that owns the state says why it cannot work: no model, no connection, a start that failed
  const missing = missingWord(helperCell.cell.value);
  if (noAssistant.value && missing !== null) {
    return missing;
  }
  const hint = helperCell.cell.value.reason ?? helperHintOf(helperPart.value, phase.value);
  if (hint !== null) {
    return hint;
  }
  if (phase.value === 'paused') {
    return `${w().common.assistant} ${helperPausedWord()}`;
  }
  if (phase.value === 'waiting') {
    return t().helper.waitsGpu;
  }
  if (phase.value === 'running') {
    return frames.describing === null ? t().helper.writes : t().helper.reads;
  }
  const departed = helperDepartedOf(draft);
  return t().helper.doLabel({
    create: creating.value,
    negative: negativeOpen.value,
    departed: departed.join(', '),
  });
});
/** The square's state: refused (busy, nothing written, no assistant off the PC) or open, and its tooltip. */
const gate = computed(() =>
  writerGateOf({
    missing: noAssistant.value ? (helperCell.cell.value.empty ?? w().common.assistant) : null,
    onPc,
    busy: phase.value !== 'idle',
    empty: creating.value && !hasIdea.value,
    label: label.value,
  }),
);

/** A helper's run as a row of the action history. */
const corrected = (): string => t().helper.corrected;

/** The fields as they were when the call was sent. */
interface Sent {
  prompt: string;
  negative: string;
  /** The negative was open, so it went along. */
  withNegative: boolean;
  /** The trimmed instruction that went along. */
  brief: string;
}

/** The user changed the prompt, or the negative that was sent, while the call ran. */
const changedSince = (sent: Sent): boolean =>
  draft.prompt !== sent.prompt || (sent.withNegative && draft.negative !== sent.negative);

/** The answer of a call whose panel is not on screen: into that panel's fields, when they still hold what was sent; nothing else (no row, no toast). */
function applyAside(
  panel: ReturnType<typeof draft.pinned>,
  answer: PromptCorrection,
  sent: Sent,
): void {
  if (panel.prompt !== sent.prompt) {
    return;
  }
  panel.prompt = answer.positive;
  if (sent.withNegative && panel.negative === sent.negative && answer.negative !== undefined) {
    panel.negative = answer.negative;
  }
  if (panel.idea.trim() === sent.brief) {
    panel.idea = '';
  }
}

/** The toast of a successful run: the model's note (cut), then the code's count of what happened to the negative. */
function successText(
  note: string | undefined,
  sentNegative: string,
  negative: string | undefined,
): string {
  const trimmed = note?.trim() ?? '';
  const shown = trimmed.length > NOTE_MAX ? `${trimmed.slice(0, NOTE_MAX)}…` : trimmed;
  const tail = negative === undefined ? '' : negativeTail(sentNegative, negative);
  return [shown === '' || /[.!?…]$/.test(shown) ? shown : `${shown}.`, tail]
    .filter((part) => part !== '')
    .join(' ');
}

/** Puts the answer into the fields: the prompt always, the negative when it was sent, came back and is still open. */
function apply(answer: PromptCorrection, sent: Sent): void {
  const negative = sent.withNegative && negativeOpen.value ? answer.negative : undefined;
  draft.prompt = answer.positive;
  if (negative !== undefined) {
    quiet(() => {
      draft.negative = negative;
    });
  }
  // text typed while the call ran is the next change, not the brief that was just used
  const ideaUsed = draft.idea.trim() === sent.brief ? draft.idea : undefined;
  if (ideaUsed !== undefined) {
    draft.idea = '';
  }
  const text = successText(helperNote(answer), sent.negative, negative);
  // a flip swaps the fields that stand now for the ones before the run (the negative only when the run touched it, the «Задум» only when the run used it up)
  const fields = swapFlips(
    { prompt: sent.prompt, negative: sent.negative, idea: ideaUsed },
    {
      read: () => ({
        prompt: draft.prompt,
        negative: draft.negative,
        idea: ideaUsed === undefined ? undefined : draft.idea,
      }),
      write: (value) => {
        draft.prompt = value.prompt;
        if (negative !== undefined) {
          quiet(() => {
            draft.negative = value.negative;
          });
        }
        if (value.idea !== undefined) {
          draft.idea = value.idea;
        }
      },
    },
  );
  const act = {
    // the model's note may quote the prompt: never a row's label
    label: corrected(),
    mark: 'prompt' as const,
    undo: fields.undo,
    redo: fields.redo,
  };
  // a run is a row with or without a toast to say it
  if (text === '') {
    recordAct(act);
  } else {
    showToast({ text, ...act });
  }
}

/** What the toast's «Асистент» does: open that section (another device changes nothing there, so it gets no button). */
function llmOpener(): (() => void) | undefined {
  return onPc
    ? () => {
        settings.open('other', 'llm');
      }
    : undefined;
}

/**
 * The press on an assistant that is not there: the toast says the real cause, as the «Асистент» cell reads it («Моделей немає», «Немає зʼєднання»,
 * «Сервер не віддав моделей»), and on the PC offers the section where it is fixed — the other server's connection page when that is the cause. Another
 * device gets the same fact and «Лише з ПК».
 */
function door(): void {
  const cell = helperCell.cell.value;
  const cause = cell.empty ?? w().common.assistant;
  if (!onPc) {
    showToast({ text: w().common.withPcOnly(cause) });
    return;
  }
  showToast({
    text: cause,
    action: {
      label: cell.connect ? w().common.sectionCloudModels : w().common.assistant,
      run: () => {
        settings.open('other', cell.connect ? CLOUD_SECTION : 'llm');
      },
    },
  });
}

/**
 * The press on an assistant whose start failed or that has no model or engine: nothing is sent, the toast says why in the assistant's own
 * words (the bell keeps a failure) and on the PC offers «Асистент», the section where it is fixed; another device gets the fact and «Лише з ПК».
 */
function cannot(why: AssistantGap): void {
  const open = llmOpener();
  showToast({
    text: open === undefined ? w().common.withPcOnly(why.text) : why.text,
    failed: why.failed,
    ...(open === undefined ? {} : { action: { label: w().common.assistant, run: open } }),
  });
}

/** A press on the grey field is the door too. */
function onIdeaClick(): void {
  if (noAssistant.value) {
    door();
  }
}

/**
 * Writes the prompts from the «Задум» (or improves the prompt); tells whether the answer was applied. Every door comes here (the square,
 * Enter, Ctrl+K, «Згенерувати» with empty prompts): without an assistant it is the door to the «Асистент» section and sends nothing.
 */
async function correct(): Promise<boolean> {
  if (noAssistant.value) {
    door();
    return false;
  }
  if (draft.helperBusy) {
    showToast({ text: helperBusy() });
    return false;
  }
  const brief = draft.idea.trim();
  const sent: Sent = {
    prompt: draft.prompt,
    negative: draft.negative,
    withNegative: negativeOpen.value,
    brief,
  };
  if (sent.prompt.trim() === '' && brief === '') {
    showToast({ text: nothingWritten() });
    field.value?.focus();
    return false;
  }
  if (gap.value !== null && gap.value.kind !== 'absent' && gap.value.kind !== 'unset') {
    cannot(gap.value);
    return false;
  }
  // memory.status says the helper is out of a manual type's memory: the studio would refuse with a typed 409 (a red console
  // line on every press), so the toast it would have shown stands here and nothing is sent
  if (helperOut.value) {
    showToast({
      text: w().web.features.compose.helper.notLoaded,
      action: {
        label: w().common.toMemory,
        run: () => {
          loadHelperAndRetry(client, () => void correct());
        },
      },
    });
    return false;
  }
  // the call belongs to the panel that made it: its marks and its answer stay there if the user goes to another workspace meanwhile
  const panel = draft.pinned();
  const panelId = draft.panelId;
  const taskId = beginHelperCall(panel);
  let applied = false;
  try {
    const answer = await client.prompt.correct({
      positive: sent.prompt,
      ...(sent.withNegative ? { negative: sent.negative } : {}),
      ...(brief === '' ? {} : { instruction: brief }),
      taskId,
      // the draft's project: a call of the anonymous session stays the session's (its queue label, its log lines)
      ...(scope.projectId.value === null ? {} : { projectId: scope.projectId.value }),
      ...helperLoras(draft),
      ...helperLanguage(),
      ...helperPictures(draft, composer.info.value),
      ...helperSamplingOf(draft),
    });
    if (draft.panelId !== panelId) {
      // the panel is aside: its answer goes in quietly if the words are still the ones sent, and no toast speaks of another workspace
      applyAside(panel, answer, sent);
    } else if (changedSince(sent)) {
      showToast({ text: w().web.features.compose.describe.textChanged });
    } else {
      apply(answer, sent);
      applied = true;
    }
  } catch (error) {
    if (draft.panelId !== panelId) {
      return false;
    }
    const said = helperCancelled(error)
      ? { text: helperCancelledText(), failed: false }
      : errorToast(error, t().helper.unavailable);
    showToast({
      // another device cannot open the section: the same fact, and why there is no button
      text: llmFixIsPcOnly(error, llmOpener()) ? w().common.withPcOnly(said.text) : said.text,
      failed: said.failed,
      // the studio's own model cannot answer (no model, no start, no engine): the fix is in «Асистент»
      ...llmFix(error, llmOpener(), () => {
        loadHelperAndRetry(client, () => void correct());
      }),
    });
  } finally {
    endHelperCall(panel);
  }
  return applied;
}

/** A press on the square: a refused one does nothing (its tooltip says why), the others write. */
function onWrite(): void {
  if (!gate.value.refused) {
    void correct();
  }
}

defineExpose({ correct });
</script>

<template>
  <div class="c-correction-row" :class="{ 'c-correction-row_rest': !hasIdea }">
    <div
      class="c-correction-row__idea"
      :class="{ 'c-correction-row__idea_off': noAssistant }"
      data-testid="idea"
      @click="onIdeaClick"
    >
      <c-field
        v-model="draft.idea"
        ref="field"
        class="c-correction-row__field"
        :placeholder="w().common.idea"
        :readonly="noAssistant"
        multiline
        fill
        size="prompt"
        :clear-name="w().common.idea"
        @keydown.enter.exact.prevent="() => void correct()"
      />
    </div>
    <div class="c-correction-row__bar">
      <c-button
        ref="writer"
        class="c-correction-row__write"
        square
        :idle="!hasIdea && phase === 'idle'"
        :busy="phase === 'running'"
        :aria-busy="phase === 'idle' ? undefined : 'true'"
        :aria-label="label"
        :aria-disabled="gate.refused ? 'true' : undefined"
        :data-gap-free="BAR_GAP_REASON"
        data-testid="idea-write"
        @click="onWrite"
      >
        <!-- waiting for the GPU the pencil gives way to the queue's own icon: lit and still, a place in the line -->
        <c-icon :name="phase === 'waiting' ? 'queue' : 'prompt-write'" />
      </c-button>
      <c-tooltip
        :target="writerTarget"
        :text="gate.tip"
        :kbd="phase === 'idle' && !noAssistant ? shortcutKeys('generate.correct') : undefined"
      />
      <slot />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the foot: the «Задум» block over the bar, on its own surface (one fine step lighter than the bar level, with its own wells); the full-width line is its top
.c-correction-row
  display: flex
  flex-direction: column
  min-width: 0
  +surface(idea)
  +hairline(top)

.c-correction-row__idea
  position: relative
  display: flex
  flex: 1
  flex-direction: column
  min-height: 0
  padding: space(3) var(--scroll-pad-end, #{space(4)}) 0 space(4)
  // the phone's foot is as high as its content: the open field keeps a few lines of its own
  +phone
    min-height: calc(#{size(cell-min-h)} * 2)

.c-correction-row__field
  flex: 1
  min-height: 0

// on the phone an empty «Задум» rests at three lines and grows once the field has the focus (or text), so the rows above it keep the screen; the
// panel gives the free height to its scrolling part then
.c-correction-row_rest:not(:focus-within)
  +phone
    flex: none
    min-height: 0

.c-correction-row_rest:not(:focus-within) .c-correction-row__idea
  +phone
    flex: none
    min-height: 0
    height: calc(#{space(3)} + #{lh(2)} * 3)

// without an assistant the field stands grey and a press on it is the door to the «Асистент» section
.c-correction-row__idea_off
  cursor: pointer
  +tone(3)

// the square and «Згенерувати» share the bar's height; the surface under them is the block's
.c-correction-row__bar
  display: flex
  flex: none
  gap: space(2)
  // the foot's padding: the add door in the gallery's corner stands at the same inset (`foot-inset()`)
  padding: foot-inset()
  // the same room above and below the buttons
  +phone
    padding: space(3) space(4)

// a running call: the pencil breathes, as the other icons of a call do
.c-correction-row__write.c-button_busy :deep(.c-icon)
  +animate(c-icon-pulse, pulse, infinite)
</style>
