<script setup lang="ts">
import { nextTick, ref } from 'vue';

import { w } from '../../../shared/i18n/index.ts';
import { focusLeft, isEnter } from '../../../shared/lib/index.ts';
import { CField, CIconButton, CNoteLine } from '../../../shared/ui/index.ts';
import { engineFlagsLabel } from '../engine-flags-view.ts';
import { useEngineFlags } from '../use-engine-flags.ts';

/**
 * `<c-environment-flags engine="comfy" :readonly="readOnly" />` — the «Додаткові прапори рушія» of an engine's row in
 * «Локальний рушій» (`use-engine-flags` holds its draft, refusal and commit), under the name: «Прапори» and the words the engine is started with (`--lowvram --reserve-vram 2`, or «немає») with a pencil at the
 * line's end that turns the line into the editor in place: a `c-field` with the flags as one line of words, committed when focus leaves it or on Enter
 * (a commit answers `true` for a refused change: the caret stays in the field and the refusal says why), taken back by Esc. A good commit returns to the
 * line. The note stands under the line, in either form (a refusal in the secondary tone, a fact in the tertiary one) and holds no room when empty.
 * `readonly` (another device, where `settings.set` is not allowed) shows the words and no pencil. The parent places it.
 */
const t = () => w().web.widgets.cSettingsEnvironment.flags;
const props = defineProps<{
  /** Whose flags: ComfyUI's `engine.flags` or llama.cpp's `llm.flags`. */
  engine: 'comfy' | 'llama';
  readonly: boolean;
}>();
const flags = useEngineFlags(props.engine);
const { text, note } = flags;

const editing = ref(false);
const field = ref<{ focus: () => void } | null>(null);

/** The pencil: the line becomes the editor with the caret in it. */
async function begin(): Promise<void> {
  editing.value = true;
  await nextTick();
  field.value?.focus();
}

/** Focus leaving the editor commits; a refusal keeps the caret in it, a good commit (or none needed) returns to the line. */
function onFocusOut(event: FocusEvent): void {
  if (!focusLeft()) {
    return;
  }
  const input = event.target;
  void Promise.resolve(flags.commit()).then((refused) => {
    if (!refused) {
      editing.value = false;
    } else if (input instanceof HTMLInputElement && input.isConnected) {
      input.focus();
    }
  });
}

function onKeydown(event: KeyboardEvent): void {
  if (isEnter(event) && event.target instanceof HTMLInputElement) {
    event.target.blur();
  }
}

/** Esc takes an unsent edit back (the parent's reading) and leaves the editor; with nothing to take back it lets the page close. */
function onEscape(event: KeyboardEvent): void {
  flags.onEscape(event);
  if (event.defaultPrevented) {
    editing.value = false;
  }
}
</script>

<template>
  <div class="c-environment-flags" data-testid="engine-flags">
    <c-field
      v-if="editing"
      ref="field"
      v-model="text"
      class="c-environment-flags__field"
      clear-on-focus
      :clear-row="false"
      :label="engineFlagsLabel()"
      :placeholder="t().none"
      :clear-label="t().clear"
      @focusout="onFocusOut"
      @keydown="onKeydown"
      @keydown.esc="onEscape"
    />
    <div v-else class="c-environment-flags__line">
      <span class="c-environment-flags__label">{{ t().short }}</span>
      <span
        class="c-environment-flags__words"
        :class="{ 'c-environment-flags__words_none': text === '' }"
        data-testid="engine-flags-text"
      >
        {{ text === '' ? t().none : text }}
      </span>
      <c-icon-button
        v-if="!readonly"
        icon="rename"
        size="compact"
        class="c-environment-flags__pencil"
        :label="engineFlagsLabel()"
        data-testid="engine-flags-edit"
        @click="() => void begin()"
      />
    </div>
    <c-note-line
      v-if="note.kind !== 'none'"
      inline
      :strong="note.kind === 'refusal'"
      :role="note.kind === 'refusal' ? 'alert' : 'status'"
      data-testid="engine-flags-note"
    >
      {{ note.text }}
    </c-note-line>
  </div>
</template>

<style lang="sass" scoped>
.c-environment-flags
  display: flex
  flex-direction: column

// the words and the compact pencil on the label's own line right under the name: the 24 px pencil hangs over the line, centred on it
.c-environment-flags__line
  display: flex
  align-items: center
  gap: space(2)
  min-height: lh(1)

// the 24 px pencil is taller than the line: it hangs over it, centred, and adds no height
.c-environment-flags__pencil
  +hang-over(size(icon-btn-sm), lh(1))

.c-environment-flags__label
  flex: none
  +text(label)

.c-environment-flags__words
  min-width: 0
  overflow-wrap: anywhere

// «немає» is one word: a crowded row (the white button beside it on a phone) never breaks it
.c-environment-flags__words_none
  flex: none
  white-space: nowrap
  +text(label, 1)

.c-environment-flags__field
  min-height: size(icon-btn)
</style>
