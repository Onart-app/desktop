<script setup lang="ts">
import { LLM_KNOB_KEYS } from '@onart/contracts';
import { computed, reactive, ref, watch } from 'vue';

import { knobPatch, knobRows } from '../../../entities/llm/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { useDelayedCommit } from '../../../shared/lib/index.ts';
import {
  CIcon,
  CPageGroup,
  CPageRow,
  CSettingRow,
  CSlider,
  CTooltip,
  showToast,
} from '../../../shared/ui/index.ts';
import CCloudKey from '../c-cloud-key/index.vue';
import CCloudMoreRow from '../c-cloud-more-row/index.vue';
import CCloudPage from '../c-cloud-page/index.vue';
import CCloudUseRow from '../c-cloud-use-row/index.vue';
import { useKeyField } from '../use-cloud-providers.ts';
import { useModelsShown } from '../use-models-shown.ts';

import type { CheckLine, KnobRow, Refusal } from '../../../entities/llm/index.ts';
import type { LlmKnobKey, LlmServer, LlmSettings, LlmSettingsPatch } from '@onart/contracts';

/**
 * `<c-cloud-server :server :saved :check :models :commit :read-only @back />` — an assistant server's page, in place of the groups (← «Назад» or a free Esc
 * comes back): its address as a fact beside its key (write-only: a typed key is ONE `settings.set` with `serverKey`, which the studio checks with the
 * server first (a key it refuses reads «Ключ не підійшов»); «Забути ключ» sends an empty one, each toasting [Скасувати], which puts the old key back), the switch «Для асистента» (on writes `llm.active`, the key the panel's «Асистент» menu writes too; the
 * server in use has no other to give the assistant to, so its switch stands on, disabled), the knobs its server reports (only on the server in use, whose
 * check reported them: the studio's table gives their range), its models (the first eight; «Ще N» shows the rest in place; the panel's pick wears the pin
 * «Обрана в меню «Асистент»») and «Видалити підключення» at the head's end (ONE `settings.set` with `disconnect`, then back). No model is picked here.
 * Test ids: `server-detail-title`, `server-key`, `server-key-refused`, `server-in-use`, `server-knob-<key>`, `server-models`, `server-model-<i>`, `server-more`, `server-remove`.
 */
const props = defineProps<{
  server: LlmServer;
  saved: LlmSettings;
  /** The check of the server in use: its reported knobs. */
  check: CheckLine;
  /** The models this server listed at its last check. */
  models: readonly string[];
  commit: (patch: LlmSettingsPatch, label?: string) => Promise<Refusal | null>;
  readOnly?: boolean | undefined;
}>();
const emit = defineEmits<{ back: [] }>();
const t = () => w().web.widgets.cSettingsCloud;

const inUse = computed(() => props.saved.active === props.server.id);

// ---- the key (write-only) ----
/** Puts back the key the last change took away (the studio kept it in memory), on this server. */
async function restoreKey(): Promise<void> {
  if ((await props.commit({ restoreApiKey: true })) !== null) {
    showToast({ text: t().keyNotRestored, failed: true });
  }
}
const undo = () => ({ label: w().common.undo, run: () => void restoreKey() });
const key = useKeyField(
  async (text) => {
    const had = props.server.keySet;
    // the studio asks the server with the key first: a key it refuses is the studio's judgement of the value
    const refusal = await props.commit({ serverKey: { id: props.server.id, key: text } });
    if (refusal !== null) {
      return refusal === 'invalid' ? 'refused' : 'failed';
    }
    if (had) {
      showToast({ text: t().keyReplaced, action: undo() });
    }
    return 'stored';
  },
  () => t().keyNotSaved,
);

async function dropKey(): Promise<void> {
  if ((await props.commit({ serverKey: { id: props.server.id, key: '' } })) === null) {
    showToast({ text: t().keyDropped, action: undo() });
  } else {
    showToast({ text: t().keyNotDropped, failed: true });
  }
}

async function use(): Promise<void> {
  if ((await props.commit({ active: props.server.id })) !== null) {
    showToast({ text: t().knobNotSaved, failed: true });
  }
}

async function remove(): Promise<void> {
  if ((await props.commit({ disconnect: props.server.id })) === null) {
    emit('back');
  } else {
    showToast({ text: t().connectionNotRemoved, failed: true });
  }
}

// ---- the knobs the server in use reported ----
const knobs = computed<KnobRow[]>(() => (inUse.value ? knobRows(props.check, props.saved) : []));
/** The values moved and not yet taken back by the saved ones: a slider shows its draft while one waits. */
const drafts = reactive<Partial<Record<LlmKnobKey, number>>>({});
const shown = (row: KnobRow): number => drafts[row.key] ?? row.value;

/** Sends a slider's value when it differs from the saved one; a refusal puts the saved one back. */
async function sendKnob(knob: LlmKnobKey): Promise<void> {
  const row = knobs.value.find((one) => one.key === knob);
  const value = drafts[knob];
  if (row === undefined || value === undefined || value === row.value) {
    Reflect.deleteProperty(drafts, knob);
    return;
  }
  const reason = await props.commit(
    knobPatch(row, value, props.saved, props.server.id),
    knob === 'temperature' ? t().temperatureChanged : undefined,
  );
  if (reason !== null) {
    Reflect.deleteProperty(drafts, knob);
    showToast({ text: t().knobNotSaved, failed: true });
  }
}
// a move still waiting when the page closes (Esc, «Назад», the modal) is sent by `useDelayedCommit`, not dropped
const knobWait = useDelayedCommit<LlmKnobKey>(sendKnob);

function moveKnob(row: KnobRow, value: number): void {
  drafts[row.key] = value;
  knobWait.schedule(row.key);
}

// the echo of a commit takes the draft back, but a move still waiting keeps it
watch(
  () => knobs.value.map((row) => row.value).join(),
  () => {
    for (const knob of LLM_KNOB_KEYS) {
      if (!knobWait.pending(knob)) {
        Reflect.deleteProperty(drafts, knob);
      }
    }
  },
);

// ---- the models ----
const { all, listed, more } = useModelsShown(() => props.models);
const marks = ref<(HTMLElement | null)[]>([]);
</script>

<template>
  <c-cloud-page
    test-prefix="server"
    :title="server.host"
    :read-only="readOnly"
    @back="emit('back')"
    @remove="() => void remove()"
  >
    <c-page-row :cells="2">
      <c-setting-row :title="t().address" :value="server.address" data-testid="server-address" />
      <c-setting-row
        v-if="readOnly"
        :title="t().apiKey"
        :value="server.keySet ? t().keySet : t().keyNone"
      />
      <c-cloud-key
        v-else
        :field="key"
        :placeholder="server.keySet ? t().keySet : t().keyNone"
        :stored="server.keySet"
        test-id="server-key"
        @forget="() => void dropKey()"
      />
    </c-page-row>
    <c-cloud-use-row
      :title="t().useInAssistant"
      :note="t().useInAssistantNote"
      :active="inUse"
      :read-only="readOnly"
      test-id="server-in-use"
      @use="() => void use()"
    />
    <c-page-row v-for="row in knobs" :key="row.key" :cells="readOnly ? 1 : undefined">
      <c-setting-row v-if="readOnly" :title="row.label" :value="String(row.value)" />
      <c-slider
        v-else
        :model-value="shown(row)"
        :label="row.label"
        :min="row.min"
        :max="row.max"
        :step="row.step"
        :default-value="row.reset"
        :data-testid="`server-knob-${row.key}`"
        @update:model-value="(value: number) => moveKnob(row, value)"
      />
    </c-page-row>
    <c-page-group v-if="models.length > 0" :title="t().models" data-testid="server-models">
      <c-page-row list>
        <div
          v-for="(model, at) in listed"
          :key="model"
          class="c-cloud-server__line"
          :data-testid="`server-model-${at}`"
        >
          <span class="c-cloud-server__name">{{ model }}</span>
          <span
            v-if="model === server.model"
            :ref="(element) => (marks[at] = element as HTMLElement | null)"
            class="c-cloud-server__mark"
            :aria-label="t().modelInUse"
            data-testid="server-model-picked"
            ><c-icon name="pin" /><c-tooltip :target="marks[at] ?? null" :text="t().modelInUse"
          /></span>
        </div>
      </c-page-row>
      <c-cloud-more-row v-if="more > 0" :more="more" data-testid="server-more" @show="all = true" />
    </c-page-group>
  </c-cloud-page>
</template>

<style lang="sass" scoped>
// a line of the models' run: the name, and the in-use mark at the line's end; as tall as an icon button on the page's side inset, the lines
// touching, the run's own inset above and below
.c-cloud-server__line
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(3)
  min-height: size(icon-btn)
  --page-inset-y: 0
  +page-padding

.c-cloud-server__name
  min-width: 0
  +text(value)
  +truncate

// the mark of the model the panel's «Асистент» menu took
.c-cloud-server__mark
  display: inline-flex
  +tone(1, icon)
</style>
