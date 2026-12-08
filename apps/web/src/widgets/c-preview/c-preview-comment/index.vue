<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, ref, watch } from 'vue';

import { isEscape, savesComment } from '../../../shared/lib/index.ts';
import { CField, CTooltip } from '../../../shared/ui/index.ts';

import type { FrameId } from '@onart/contracts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview;

/** From this many characters the counter shows (the studio keeps 1000, `COMMENT_MAX_LENGTH`). */
const COUNTER_FROM = 900;
const LIMIT = 1000;

/**
 * `<c-preview-comment :frame-id :saved @save @remove />` — the user's comment on the open frame, the
 * first block of the info panel: a field with the placeholder «Коментар» that saves when it loses focus or on
 * Ctrl+Enter, forgets the edit on Esc, and deletes the comment with its ✕ («Видалити коментар»; the parent
 * offers «Скасувати»). Emptying the text and leaving the field deletes too. Past 900 characters the number of characters left shows in the field's corner under the ×.
 * `save` carries the trimmed text and is not sent when nothing changed; the field follows `saved` (and the frame)
 * unless the user is typing something new. The field's keys stay its own: Esc and Ctrl+Enter never reach the preview, the
 * gallery or the parameters panel. The textarea is what the preview focuses for «Коментар…» and C.
 */
const props = defineProps<{
  frameId: FrameId;
  /** The comment the studio holds; null when there is none. */
  saved: string | null;
}>();
const emit = defineEmits<{
  save: [text: string];
  remove: [];
}>();

const draft = ref(props.saved ?? '');
const counter = ref<HTMLElement | null>(null);
/** How many characters the comment may still take. */
const charsLeft = computed(() => LIMIT - draft.value.length);
/** What the studio holds as far as this block knows: set again the moment it sends a change, so a blur cannot send it twice. */
let known = props.saved ?? '';
let typing = false;

watch(
  () => props.frameId,
  () => {
    known = props.saved ?? '';
    draft.value = known;
  },
);
watch(
  () => props.saved,
  (now, before) => {
    known = now ?? '';
    // a text being typed is left alone; an untouched field (nothing typed since the last value) follows the studio, «Скасувати» among it
    if (!typing || draft.value.trim() === (before ?? '')) {
      draft.value = known;
    }
  },
);

/** Sends what changed: a text to save, or the end of the comment. */
function commit(): void {
  const text = draft.value.trim();
  if (text === known) {
    draft.value = known;
    return;
  }
  const before = known;
  known = text;
  if (text === '') {
    if (before !== '') {
      emit('remove');
    }
    draft.value = '';
  } else {
    emit('save', text);
  }
}

function onClear(): void {
  if (known !== '') {
    known = '';
    emit('remove');
  }
}

function onFocusin(): void {
  typing = true;
}

function onFocusout(): void {
  typing = false;
  commit();
}

/** Leaves the field; its blur sends the change. */
function leave(event: KeyboardEvent): void {
  if (event.target instanceof HTMLElement) {
    event.target.blur();
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (isEscape(event)) {
    // the edit is forgotten, and Esc stays here (it must not close the preview)
    event.preventDefault();
    event.stopPropagation();
    draft.value = known;
    leave(event);
  } else if (savesComment(event)) {
    // Ctrl+Enter is «Згенерувати» in the parameters panel: here it saves
    event.preventDefault();
    event.stopPropagation();
    leave(event);
  }
}
</script>

<template>
  <section class="c-preview-comment" data-testid="preview-comment">
    <c-field
      v-model="draft"
      multiline
      grow
      :rows="2"
      :placeholder="t().comment.placeholder"
      :maxlength="LIMIT"
      :clear-label="t().comment.remove"
      :clear-row="false"
      @clear="onClear"
      @focusin="onFocusin"
      @focusout="onFocusout"
      @keydown="onKeydown"
    />
    <span
      v-if="draft.length > COUNTER_FROM"
      ref="counter"
      class="c-preview-comment__count"
      data-testid="comment-count"
    >
      {{ charsLeft }}
      <c-tooltip :target="counter" :text="t().comment.charsLeft(String(charsLeft))" />
    </span>
  </section>
</template>

<style lang="sass" scoped>
.c-preview-comment
  position: relative
  display: flex
  flex-direction: column
  min-width: 0

// shows only near the limit: the characters left, in the field's trailing corner under the ×, over the room the text
// already leaves for it, so the panel never shifts when it appears
.c-preview-comment__count
  position: absolute
  right: 0
  bottom: 0
  width: size(icon-btn)
  text-align: center
  font-variant-numeric: tabular-nums
  +text(hint)
</style>
