<script setup lang="ts">
import { f, w } from '../../../shared/i18n/index.ts';
import { computed, reactive, ref, watch } from 'vue';

import {
  contextOfK,
  contextSlider,
  contextToK,
  contextWord,
  formatNeed,
  profileNote,
  SLIDER_ROWS,
} from '../../../entities/llm/index.ts';
import { useDelayedCommit } from '../../../shared/lib/index.ts';
import { CPage, CPageRow, CRecommendedSlider } from '../../../shared/ui/index.ts';

import type { Refusal, SamplingKey } from '../../../entities/llm/index.ts';
import type { LlmInstalled, LlmModelOverrides } from '@onart/contracts';

/**
 * `<c-llm-params :model="model" :phone="false" :commit="commit" />` — the «Параметри» tab of an installed model's card: the model's own values over the family's recommended ones, as sliders, two to a row — «Температура | Top-p», «Top-k | Min-p»,
 * «Повтори» alone, then «Контекст» alone (it rests only on the sizes the model offers: 4k doubling up to its own length, those that do not fit this PC left out; the memory the one in force needs under it) — whose notch and reset
 * value are the RECOMMENDED value (a dim line marks it; a departed value reads primary; double-click or Backspace returns to it), the first
 * row's label line saying whose they are («Рекомендовані для Qwen3.5», «Рекомендовані — загальні»). Where the model runs is not here: the memory
 * placement decides. A slider's value is its own draft, committed 300 ms after the last move through `commit` with only that key (a refusal
 * puts the slider back on the value in force; a move still waiting when the card closes is sent, not dropped); the studio drops a value equal
 * to the recommended one and the next ✦ uses the new value, no restart, while a new context restarts the server when the model is the helper.
 * The drafts follow the model when it changes elsewhere. On a phone the values are words, no controls.
 * Test ids: `llm-slider-<key>`, `llm-slider-context`, `llm-context-need`, `llm-param-<key>` (the phone's words).
 */
const t = () => w().web.widgets.cSettingsLlm;
const props = defineProps<{
  model: LlmInstalled;
  phone: boolean;
  /** Sends one patch of the model's own values; null when it went through, else the kind of refusal. */
  commit: (patch: LlmModelOverrides) => Promise<Refusal | null>;
}>();

/** What the delayed commit waits on: a sampling slider, or the context. */
type Key = SamplingKey | 'context';

const drafts = reactive<Record<SamplingKey, number>>({
  temperature: props.model.effective.temperature,
  topP: props.model.effective.topP,
  topK: props.model.effective.topK,
  minP: props.model.effective.minP,
  presencePenalty: props.model.effective.presencePenalty,
});
// a move still waiting when the card closes (Esc, «Назад», the modal) is sent by `useDelayedCommit`, not dropped
const contextK = ref(contextToK(props.model.effective.context));
const { schedule, pending } = useDelayedCommit<Key>(send);

// a value changed elsewhere (another tab, the CLI) or settled by the studio: the draft follows, unless the user is moving it
watch(
  () => props.model.effective,
  (now) => {
    for (const key of Object.keys(drafts) as SamplingKey[]) {
      if (!pending(key)) {
        drafts[key] = now[key];
      }
    }
    if (!pending('context')) {
      contextK.value = contextToK(now.context);
    }
  },
);

/** Commits the draft of `key` when it differs from the value in force; a refusal puts the slider back on that value. */
function send(key: Key): void {
  if (key === 'context') {
    const context = contextOfK(contextK.value, props.model.contexts);
    if (context !== null && context !== props.model.effective.context) {
      void props.commit({ context }).then((refusal) => {
        if (refusal !== null) {
          contextK.value = contextToK(props.model.effective.context);
        }
      });
    }
    return;
  }
  const value = drafts[key];
  if (value !== props.model.effective[key]) {
    void props.commit({ [key]: value }).then((refusal) => {
      if (refusal !== null) {
        drafts[key] = props.model.effective[key];
      }
    });
  }
}

const slider = computed(() => contextSlider(props.model.contexts));
const note = computed(() => profileNote(props.model.profile));

/** A value as the phone's words read it: «0,7», «20». */
const word = (value: number): string => f().decimal(value);
</script>

<template>
  <c-page data-testid="llm-params">
    <c-page-row class="c-llm-params__body">
      <template v-if="phone">
        <p class="c-llm-params__note">{{ note }}</p>
        <dl class="c-llm-params__words">
          <div class="c-llm-params__word">
            <dt class="c-llm-params__term">{{ t().context }}</dt>
            <dd data-testid="llm-param-context">
              {{ contextWord(model.effective.context) }}
            </dd>
          </div>
          <template v-for="row in SLIDER_ROWS" :key="row[0]?.key">
            <div v-for="one in row" :key="one.key" class="c-llm-params__word">
              <dt class="c-llm-params__term">{{ one.label }}</dt>
              <dd :data-testid="`llm-param-${one.key}`">
                {{ word(model.effective[one.key]) }}
              </dd>
            </div>
          </template>
        </dl>
      </template>
      <template v-else>
        <p class="c-llm-params__note" data-testid="llm-profile-note">{{ note }}</p>
        <div
          v-for="row in SLIDER_ROWS"
          :key="row[0]?.key"
          class="c-llm-params__sliders"
          :class="{ 'c-llm-params__sliders_single': row.length === 1 }"
        >
          <c-recommended-slider
            v-for="one in row"
            :key="one.key"
            :model-value="drafts[one.key]"
            :spec="one"
            :recommended="model.recommended[one.key]"
            :data-testid="`llm-slider-${one.key}`"
            @update:model-value="
              (value) => {
                drafts[one.key] = value;
                schedule(one.key);
              }
            "
          />
        </div>
        <div class="c-llm-params__context">
          <c-recommended-slider
            :model-value="contextK"
            :spec="slider.spec"
            :stops="slider.stops"
            :unit="slider.unit"
            :recommended="contextToK(model.recommended.context)"
            data-testid="llm-slider-context"
            @update:model-value="
              (value) => {
                contextK = value;
                schedule('context');
              }
            "
          />
          <p class="c-llm-params__need" data-testid="llm-context-need">
            {{ formatNeed(model.needMb) }}
          </p>
        </div>
      </template>
    </c-page-row>
  </c-page>
</template>

<style lang="sass" scoped>
// the page's one block: the note, the slider rows and the context, 12 px apart
.c-llm-params__body
  display: flex
  flex-direction: column
  gap: space(3)

// whose recommended values the notches mark, above the first slider row
.c-llm-params__note
  +text(hint)

// the context slider with the memory the value in force needs under it, in the notes' step
.c-llm-params__context
  display: flex
  flex-direction: column
  gap: space(1)

.c-llm-params__need
  +text(hint)

// two sliders to a row; the last one alone spans it
.c-llm-params__sliders
  display: grid
  grid-template-columns: repeat(2, minmax(0, 1fr))
  gap: space(3)

// a row of one slider spans the whole row
.c-llm-params__sliders_single
  grid-template-columns: minmax(0, 1fr)

+container-below(panel, panel-model)
  .c-llm-params__sliders
    grid-template-columns: minmax(0, 1fr)

.c-llm-params__words
  display: flex
  flex-direction: column

.c-llm-params__word
  display: flex
  justify-content: space-between
  min-height: size(control-sm)
  align-items: center
  +text(value)

.c-llm-params__term
  +tone(2)
</style>
