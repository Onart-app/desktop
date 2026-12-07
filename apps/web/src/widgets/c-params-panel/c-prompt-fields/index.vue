<script setup lang="ts">
import { PRESET_NAME_MAX } from '@onart/contracts';
import { computed, nextTick, ref, watch } from 'vue';

import { useLoraCatalog } from '../../../entities/lora/index.ts';
import {
  cutAtWord,
  insertSnippet,
  rememberTile,
  triggerFolders,
  useComposer,
  useDraftStore,
  usePresetScope,
  replaceFieldText,
  useIntake,
  useRemovals,
} from '../../../features/compose/index.ts';
import { w } from '../../../shared/i18n/index.ts';
import { presetName } from '../../../shared/lib/index.ts';
import { CChip, CDivider, CDropZone, CField, CIconButton } from '../../../shared/ui/index.ts';
import CNegativeSection from '../c-negative-section/index.vue';
import CPresetMenu from '../c-preset-menu/index.vue';

import type { FrameId, Preset } from '@onart/contracts';
const t = () => w().web.widgets.cParamsPanel;

/**
 * The text half of the panel, the sub-areas divided by inset
 * hairlines: the «Промт» header (two fixed trailing slots: «Прозорий фон»; then the bookmark; «Редагування» stands in the references zone) and the prompt (borderless;
 * a frame dropped on it puts the frame's prompt there), and the negative section last (the «Задум» is the panel's foot, `c-correction-row`). In an edit the head reads «Що змінити» and a press of «Правити» selects the old words.
 * The bookmark is drawn in every state, an empty prompt included: it opens the menu of `c-preset-menu` — save,
 * the chosen LoRAs' trigger words, the saved prompts — and there is no row of chips and no hairline under the head. A saved
 * prompt inserts at the caret, «Замінити» replaces the field (with «Скасувати»); a trigger word goes in at the caret. The style chip stands in the head between the word and the bookmark's slots, taking the word's free room
 * (so nothing moves when it comes): the style the user chose in the bookmark's «Стиль» list, with a ✕ that takes it off; it stays through
 * prompts, goes to the request as `style` apart from the prompt, and a press on it opens the styles to choose another. `saveChip(target)` is Ctrl+S: it saves the field the focus is in at once, the menu shut; `correct()` is Ctrl+K.
 */
const composer = useComposer();
const draft = useDraftStore();
const intake = useIntake(composer);
const catalog = useLoraCatalog(() =>
  composer.info.value?.supports.loras === true ? composer.info.value.id : undefined,
);
const folders = computed(() => triggerFolders(draft.loras, catalog.data.value));
const promptField = ref<InstanceType<typeof CField> | null>(null);
const promptMenu = ref<InstanceType<typeof CPresetMenu> | null>(null);
const negative = ref<InstanceType<typeof CNegativeSection> | null>(null);
// the chip says the saved name of its text (the same cached list as the menu's), else the text cut to a name's length
const styles = usePresetScope().list(() => 'style');
const styleName = computed(() => {
  const text = draft.style.trim();
  return (
    styles.data.value?.find((one) => one.text.trim() === text)?.name ??
    cutAtWord(text, PRESET_NAME_MAX)
  );
});
const removals = useRemovals();

// an edit starts on the old words: they are selected, so the instruction typed next replaces them
watch(
  () => draft.promptFocus,
  () => {
    // the focus leaves a gallery tile for the prompt: Esc brings it back
    rememberTile();
    if (draft.promptSelect) {
      promptField.value?.selectAll();
    } else {
      promptField.value?.focus();
    }
  },
);

/** Puts `text` into the prompt at the caret, joined by a comma, and the caret after it. */
async function insertAtCaret(text: string): Promise<void> {
  const end = draft.prompt.length;
  const out = insertSnippet(draft.prompt, text, promptField.value?.caret() ?? { start: end, end });
  draft.prompt = out.text;
  await nextTick();
  promptField.value?.setCaret(out.caret);
}

/** Puts a saved prompt into the field: at the caret (a comma between), or over everything with `replace`. */
async function insert(preset: Preset, replace: boolean): Promise<void> {
  if (replace) {
    replaceFieldText('prompt', preset.text, presetName(preset));
    return;
  }
  await insertAtCaret(preset.text);
}

/** A style was chosen in the bookmark's list: it becomes the chip. */
function chooseStyle(preset: Preset): void {
  draft.style = preset.text;
}

function onFrames(ids: readonly FrameId[]): void {
  const first = ids[0];
  if (first !== undefined) {
    void intake.promptFromFrame(first);
  }
}

defineExpose({
  saveChip: (target: EventTarget | null): void => {
    void (negative.value?.contains(target) === true
      ? negative.value.save()
      : promptMenu.value?.save());
  },
});
</script>

<template>
  <div class="c-prompt-fields">
    <div class="c-prompt-fields__block">
      <div class="c-prompt-fields__head">
        <span
          class="c-prompt-fields__label"
          :class="{ 'c-prompt-fields__label_filled': draft.prompt !== '' }"
        >
          {{ draft.base ? t().whatToChange : t().prompt }}
        </span>
        <c-chip
          v-if="draft.style.trim() !== ''"
          class="c-prompt-fields__style"
          variant="attached"
          icon="prompt-style"
          :label="styleName"
          :hint="draft.style"
          :aria-label="t().styleChip(styleName)"
          data-testid="style-chip"
          @select="promptMenu?.openStyles()"
          @remove="removals.removeStyle(styleName)"
        />
        <span class="c-prompt-fields__slot">
          <c-icon-button
            v-if="composer.info.value?.supports.transparent === true"
            icon="transparent"
            :label="draft.transparent ? t().clearTransparency : t().makeTransparent"
            :pressed="draft.transparent"
            quiet
            @click="draft.transparent = !draft.transparent"
          />
        </span>
        <span class="c-prompt-fields__slot">
          <c-preset-menu
            ref="promptMenu"
            kind="prompt"
            :folders="folders"
            @insert="(preset, replace) => void insert(preset, replace)"
            @choose="chooseStyle"
            @insert-text="(text) => void insertAtCaret(text)"
          />
        </span>
      </div>
      <c-drop-zone :accepts="['frame']" :label="t().pastePrompt" @frames="onFrames">
        <c-field
          ref="promptField"
          v-model="draft.prompt"
          data-prompt-field
          :placeholder="draft.base ? '' : t().promptPlaceholder"
          multiline
          size="prompt"
          :rows="3"
          :clear-name="t().prompt"
        />
      </c-drop-zone>
    </div>
    <c-divider v-if="composer.info.value?.supports.negative" />
    <c-negative-section ref="negative" />
  </div>
</template>

<style lang="sass" scoped>
.c-prompt-fields
  display: flex
  flex-direction: column
  gap: space(3)
  min-width: 0

.c-prompt-fields__block
  display: flex
  flex-direction: column
  gap: space(2)
  min-width: 0

.c-prompt-fields__head
  display: flex
  align-items: center
  height: size(icon-btn)

// two fixed trailing slots, [transparency | save]: a slot keeps its width while its button is not drawn
.c-prompt-fields__slot
  display: inline-flex
  flex: none
  width: size(icon-btn)
  height: size(icon-btn)

.c-prompt-fields__label
  flex: 1
  min-width: 0
  +text(label)

// a label steps down once its field has content (ui-look)
.c-prompt-fields__label_filled
  +tone(3)
</style>
