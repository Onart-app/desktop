<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import {
  focusLeft,
  isEnter,
  isEscape,
  oneAtATime,
  useDelayedCommit,
} from '../../../shared/lib/index.ts';
import { DEFAULT_LLM_BASE_URL, LLM_KNOB_KEYS, LlmBaseUrlSchema } from '@onart/contracts';
import { computed, reactive, ref, watch } from 'vue';

import { checkMark, checkText, knobPatch, knobRows } from '../../../entities/llm/index.ts';
import {
  CButton,
  CField,
  CIcon,
  CIconButton,
  CPageGroup,
  CPageRow,
  CSettingRow,
  CSlider,
  CTooltip,
  showToast,
} from '../../../shared/ui/index.ts';
import CSpendLimit from '../c-spend-limit/index.vue';
import { useSpendLimit } from '../use-spend-limit.ts';

import type { CheckLine, KnobRow, Refusal } from '../../../entities/llm/index.ts';
import type { LlmKnobKey, LlmSettings, LlmSettingsPatch } from '@onart/contracts';

/**
 * `<c-cloud-assistant :saved="llm" :check="line" :checking="false" :commit="commit" @verify @recheck />` — the group «Мовні моделі» of «Хмарні моделі», the settings of the assistant's other server, rows on the page
 * (no block of its own; it is a page item): the head ends with the page's one primary button «Підключитися», then one row of two cells **[Сервер | Ключ API]**, one slider row for each knob the server reported for the chosen model
 * (the last good check's `knobs`, in the table's order, the range and step of the studio's table, a double-click resetting to the default the server reported; no check, a failed one, or none reported: no slider), and,
 * when the server reports what a call costs, **Місячний ліміт, $** (the images' field: empty is none, the month's spend on its label line).
 * **Сервер** (the address, committed on `focusout` / Enter; before its × the connection state as a mark (a green check, a red warning, the sync glyph before an answer) whose tooltip and accessible name say it — «Зʼєднано, N моделей» (the one model by name: «Зʼєднано: <модель>»), «Немає зʼєднання»,
 * «Бекенд не відповідає», or «Невірна адреса» when the studio refused the text; once connected, the tooltip names the next step in the panel’s «Асистент» menu: the switch «Інший сервер», or, with the switch on and several models, the pick), **Ключ API** (write-only: the field is
 * always empty, its placeholder says «задано» or «немає», a typed key is sent on `focusout` / Enter, the trailing × «Забути ключ» sends an
 * empty one and toasts «Ключ забрано» [Скасувати]). A slider is committed 300 ms after the last move, or at once when the card closes or «Підключитися» goes; each commit is
 * one `settings.set` through `commit` of only what changed; the view follows `settings.changed`, never the answer, and a refusal puts the slider back with «Не збережено». The studio's
 * own English words are never shown. Esc on an unsent edit takes the edit back and keeps the card open. «Підключитися» only connects — it sends
 * the edits not sent yet first (the address, the key, a slider waiting for its pause; a refused address stops it) and then runs the connection check (`verify`: «Зʼєднано, N моделей»); the helper's source is the switch of the
 * parameters panel's «Асистент» cell, not this page's. `readOnly` (another device without the right «Налаштування») draws every row as a fact. Test ids: `llm-external`, `llm-url`, `llm-key`, `llm-connect`, `llm-knob-<key>`, `llm-limit`.
 */
const props = defineProps<{
  saved: LlmSettings;
  /** The last connection check. */
  check: CheckLine;
  /** A check is running. */
  checking: boolean;
  /** Sends one patch of the «Асистент» settings; null when it went through, else the kind of refusal. */
  commit: (patch: LlmSettingsPatch, label?: string) => Promise<Refusal | null>;
  /** This device cannot change settings: every row is a fact. */
  readOnly?: boolean;
}>();
const emit = defineEmits<{
  /** The connection check, after the unsent edits went («Підключитися»). */
  verify: [];
  /** A key was replaced with one that leaves `apiKeySet` as it was: the new key is checked too. */
  recheck: [];
}>();
defineOptions({ pageItem: true });

// ---- the server address ----
const urlDraft = ref('');
const urlError = ref<string | null>(null);
const t = () => w().web.widgets.cSettingsCloud;
watch(
  () => props.saved.baseUrl,
  (baseUrl) => {
    urlDraft.value = baseUrl;
    urlError.value = null;
  },
  { immediate: true },
);

const commitUrl = oneAtATime(sendUrl);

async function sendUrl(): Promise<void> {
  const text = urlDraft.value.trim();
  if (text === props.saved.baseUrl) {
    urlDraft.value = props.saved.baseUrl;
    urlError.value = null;
    return;
  }
  // the contract's own check, before the request: a text the studio would refuse is said so with no 400 in the console
  if (!LlmBaseUrlSchema.safeParse(text).success) {
    urlError.value = t().badAddress;
    return;
  }
  // an address never set has no way back: the studio takes no empty one, so it is no row of the history
  const refusal = await props.commit(
    { baseUrl: text },
    props.saved.baseUrl === '' ? undefined : t().urlChanged,
  );
  urlError.value = refusal === 'invalid' ? t().badAddress : null;
  if (refusal === 'failed') {
    showToast({ text: t().urlNotSaved, failed: true });
  }
}

/** Focus left the address: commits it, but not when the window lost focus (Alt+Tab): half an address is not final. */
function onUrlFocusOut(): void {
  if (focusLeft()) {
    void commitUrl();
  }
}

/** Focus left the key: commits it, but not when the window lost focus. */
function onKeyFocusOut(): void {
  if (focusLeft()) {
    void commitKey();
  }
}

function onUrlKeydown(event: KeyboardEvent): void {
  if (isEnter(event)) {
    (event.target as HTMLElement).blur();
  } else if (
    isEscape(event) &&
    (urlDraft.value !== props.saved.baseUrl || urlError.value !== null)
  ) {
    urlDraft.value = props.saved.baseUrl;
    urlError.value = null;
    event.preventDefault();
  }
}

// ---- the key (write-only) ----
const keyDraft = ref('');

/** Puts back the key the last change took away (the studio kept it in memory). */
async function restoreKey(): Promise<void> {
  const hadKey = props.saved.apiKeySet;
  if ((await props.commit({ restoreApiKey: true })) === null) {
    // a key change that leaves `apiKeySet` as it was does not trip the section's watch: the key is checked here
    if (hadKey) {
      emit('recheck');
    }
  } else {
    showToast({ text: t().keyNotRestored, failed: true });
  }
}

const commitKey = oneAtATime(sendKey);

async function sendKey(): Promise<void> {
  const text = keyDraft.value.trim();
  if (text === '') {
    return;
  }
  const hadKey = props.saved.apiKeySet;
  if ((await props.commit({ apiKey: text })) === null) {
    keyDraft.value = '';
    if (hadKey) {
      showToast({
        text: t().keyReplaced,
        action: { label: w().common.undo, run: () => void restoreKey() },
      });
      emit('recheck');
    }
  } else {
    showToast({ text: t().keyNotSaved, failed: true });
  }
}

async function dropKey(): Promise<void> {
  if ((await props.commit({ apiKey: '' })) === null) {
    showToast({
      text: t().keyDropped,
      action: { label: w().common.undo, run: () => void restoreKey() },
    });
  } else {
    showToast({ text: t().keyNotDropped, failed: true });
  }
}

function onKeyKeydown(event: KeyboardEvent): void {
  if (isEnter(event)) {
    (event.target as HTMLElement).blur();
  } else if (isEscape(event) && keyDraft.value !== '') {
    keyDraft.value = '';
    event.preventDefault();
  }
}

// ---- the knobs the server reported ----
const knobs = computed(() => knobRows(props.check, props.saved));
/** The values moved and not yet taken back by the saved ones: a slider shows its draft while one waits. */
const drafts = reactive<Partial<Record<LlmKnobKey, number>>>({});
const shown = (row: KnobRow): number => drafts[row.key] ?? row.value;

/** Sends a slider's value when it differs from the saved one; a refusal puts the saved one back. */
async function sendKnob(key: LlmKnobKey): Promise<void> {
  const row = knobs.value.find((one) => one.key === key);
  const value = drafts[key];
  if (row === undefined || value === undefined || value === row.value) {
    // the knob left with a failed check, or the move ended where it began
    Reflect.deleteProperty(drafts, key);
    return;
  }
  const reason = await props.commit(
    knobPatch(row, value, props.saved),
    key === 'temperature' ? t().temperatureChanged : undefined,
  );
  if (reason !== null) {
    Reflect.deleteProperty(drafts, key);
    showToast({ text: t().knobNotSaved, failed: true });
  }
}
// a move still waiting when the card closes (Esc, «Назад», the modal) is sent by `useDelayedCommit`, not dropped
const knobWait = useDelayedCommit<LlmKnobKey>(sendKnob);

function moveKnob(row: KnobRow, value: number): void {
  drafts[row.key] = value;
  knobWait.schedule(row.key);
}

// the echo of a commit takes the draft back, but a move still waiting keeps it: the echo of an earlier one must not take the slider back
watch(
  () => knobs.value.map((row) => row.value).join(),
  () => {
    for (const key of LLM_KNOB_KEYS) {
      if (!knobWait.pending(key)) {
        Reflect.deleteProperty(drafts, key);
      }
    }
  },
);

// ---- the limit of the assistant's calls, where the server reports what a call costs ----
const limit = useSpendLimit(
  () => ({ limit: props.saved.monthlyLimit, spent: props.saved.spent ?? 0 }),
  async (value) => {
    if ((await props.commit({ monthlyLimit: value })) !== null) {
      // the shared field says «Ліміт не збережено» and keeps the typed text
      throw new Error('The limit was not saved');
    }
  },
);
const priced = computed(() => props.check.kind === 'ok' && props.check.priced === true);

// ---- «Підключитися» (it only connects; there is no «Відключитися») ----
/** The unsent edits go first, so the check meets the server as the page shows it: the address (a refused one stops the connection), the key, the sliders still waiting for their pause. */
async function connect(): Promise<void> {
  await commitUrl();
  if (urlError.value !== null) {
    return;
  }
  await commitKey();
  for (const key of LLM_KNOB_KEYS.filter((one) => knobWait.pending(one))) {
    await knobWait.flush(key);
  }
  emit('verify');
}

const stateEl = ref<HTMLElement | null>(null);
/**
 * The status tooltip once connected: the helper changes only in the panel's «Асистент» menu: its switch «Інший сервер» while it is off,
 * the pick among several models when it is on (one model is chosen by itself, so there is nothing to point to).
 */
const nextStep = computed(() => {
  if (props.check.kind !== 'ok' || props.checking) {
    return '';
  }
  if (props.saved.source === 'studio') {
    return t().nextOtherServer;
  }
  return props.check.models > 1 ? t().nextPickModel : '';
});
/**
 * The connection state lives in the address field's trailing slot: a mark in its signal tone, the words in its tooltip (the refusal of the address, else the check's words, then the next step once connected)
 * and in its accessible name.
 */
const state = computed(() => {
  const refused = urlError.value !== null;
  const text = refused ? t().badAddress : props.checking ? '…' : checkText(props.check);
  return {
    ...checkMark(props.check, props.checking, refused),
    text,
    hint: nextStep.value === '' ? text : `${text}. ${nextStep.value}`,
  };
});
</script>

<template>
  <c-page-group :title="w().common.sectionAssistant" data-testid="llm-external">
    <template v-if="!readOnly" #actions>
      <c-button compact :busy="checking" data-testid="llm-connect" @click="() => void connect()">
        {{ t().connect }}
      </c-button>
    </template>
    <c-page-row :cells="2">
      <c-setting-row
        v-if="readOnly"
        :title="t().server"
        :value="saved.baseUrl"
        data-testid="llm-url-fact"
      />
      <c-field
        v-else
        v-model="urlDraft"
        cell
        :label="t().server"
        :placeholder="DEFAULT_LLM_BASE_URL"
        data-testid="llm-url"
        @focusout="onUrlFocusOut"
        @keydown="onUrlKeydown"
      >
        <template #state>
          <span
            ref="stateEl"
            class="c-llm-external__state"
            :class="`c-llm-external__state_${state.tone}`"
            :role="state.tone === 'bad' ? 'alert' : 'status'"
            :aria-label="state.text"
            :data-testid="urlError === null ? 'llm-status' : 'llm-url-error'"
          >
            <c-icon :name="state.icon" />
            <c-tooltip :target="stateEl" :text="state.hint" />
          </span>
        </template>
      </c-field>
      <c-setting-row
        v-if="readOnly"
        :title="t().apiKey"
        :value="saved.apiKeySet ? t().keySet : t().keyNone"
        data-testid="llm-key-fact"
      />
      <c-field
        v-else
        v-model="keyDraft"
        cell
        secret
        :label="t().apiKey"
        :placeholder="saved.apiKeySet ? t().keySet : t().keyNone"
        data-testid="llm-key"
        @focusout="onKeyFocusOut"
        @keydown="onKeyKeydown"
      >
        <template #trailing>
          <c-icon-button
            v-if="saved.apiKeySet && keyDraft === ''"
            icon="close"
            :label="t().forgetKey"
            data-testid="llm-key-drop"
            @click="() => void dropKey()"
          />
        </template>
      </c-field>
    </c-page-row>
    <c-page-row v-for="row in knobs" :key="row.key" :cells="readOnly ? 1 : undefined">
      <c-setting-row
        v-if="readOnly"
        :title="row.label"
        :value="String(row.value)"
        :data-testid="`llm-knob-${row.key}-fact`"
      />
      <c-slider
        v-else
        :model-value="shown(row)"
        :label="row.label"
        :min="row.min"
        :max="row.max"
        :step="row.step"
        :default-value="row.reset"
        :data-testid="`llm-knob-${row.key}`"
        @update:model-value="(value: number) => moveKnob(row, value)"
      />
    </c-page-row>
    <c-page-row v-if="priced" :cells="1">
      <c-spend-limit :limit="limit" test-prefix="llm" :read-only="readOnly === true" />
    </c-page-row>
  </c-page-group>
</template>

<style lang="sass" scoped>
// the connection state, a mark in the address field's `state` slot, before its ×: green while connected, red when not or when the address is refused, quiet before an answer
.c-llm-external__state
  display: inline-flex
  align-items: center

.c-llm-external__state_ok
  color: signal(success)

.c-llm-external__state_bad
  +alert-icon

.c-llm-external__state_quiet
  +tone(2, icon)
</style>
