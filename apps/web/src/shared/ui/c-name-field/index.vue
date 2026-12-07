<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, onMounted, ref, useSlots } from 'vue';

import { focusLeft, isEnter, isEscape, shortcutKeys } from '../../lib/index.ts';
import CIconButton from '../c-icon-button/index.vue';

/**
 * `<c-name-field :name="project.name" :save="rename" text="title" label="Назва колекції" :maxlength="64"><template #aside>14</template></c-name-field>`
 * — a name edited in place, wearing the text it replaces (the profile header's pattern):
 * a borderless input in the type of `text` (`body` for a row, `title` for a heading), as wide as its content, so at
 * rest it cannot be told from plain text. The width comes from a CSS grid mirror — the same text in an invisible
 * `::after` in the input's own cell, plus a 2 px caret room (no trailing space: it made the name a space too wide) — which works in every browser (`field-sizing` has no Safari). The `aside`
 * (a count) stands after the name, apart by the row's gap; the ✓ shares its slot (always there, so nothing shifts) and shows,
 * by opacity, while the typed name differs from the stored one (trimmed, not empty); the count gives way to it. Enter or ✓ calls `save(name)`: `true` ends the edit, `false` keeps the text and
 * the focus (the caller already said why). Esc and a click away drop the typed name; with `saveOnBlur` a click away saves it
 * like Enter (a refusal then drops it: the focus has gone elsewhere). The ✓ keeps the focus on
 * `mousedown`, so its click lands. The `trail` slot stands between the name and that slot (a chooser's chevron): the aside and the ✓ follow it, and
 * it begins where the name's text ends (the caret's room is not part of the gap), so what it holds stands the row's gap from the text. Enter on the name unchanged closes the field without a save. `autofocus` focuses and selects the name on mount (the row after F2); `spread` is
 * the row's look: the field fills the line, the slot stands at its right edge, the ✓ reaching the edge of
 * the nav row it sits in (which has a 12 px padding). With `keepFocus` (a field that stays in a row) a save and Esc leave the focus in the field, and Esc on a name nobody changed is left to the row. Emits `close` when an edit ends.
 * With `taken` the field knows the names that are not free (the caller's list through `sameName`, the studio's own compare, the
 * thing being renamed left out): while the typed name is one of them the ✓ becomes a refused alert whose tooltip says «Така назва вже є»,
 * Enter and the ✓ do nothing, and a click away drops the name instead of saving it, so a press is never refused after the fact.
 * With `pending` a draft outside the field waits for a save (an own profile's page values): the ✓ shows and Enter or the ✓ call `save` with the name as it stands, changed or not,
 * and the name steps down a tone until the save. Esc pressed while a save runs does not drop the name: the field emits `leave` once it is stored.
 */
const props = withDefaults(
  defineProps<{
    /** The stored name; shown at rest. */
    name: string;
    /** Stores a new (trimmed) name; resolves `true` when it was stored. */
    save: (name: string) => Promise<boolean>;
    /** The type it wears: a row's body text or a heading's title. */
    text: 'body' | 'title';
    /** The accessible name of the input. */
    label: string;
    /** The longest name. */
    maxlength: number;
    /** The row's look: the field fills the line and its aside stands at the right edge. */
    spread?: boolean;
    /** Focus and select the name on mount. */
    autofocus?: boolean;
    /** Leaving the field saves the typed name as Enter does (a settings popover); otherwise it drops it. */
    saveOnBlur?: boolean;
    /** Shown in the tertiary tone while the field is empty (a new name); it also gives the empty field its width. */
    placeholder?: string | undefined;
    /** The keyboard a touch screen asks for (`numeric`: a size to type). */
    inputmode?: 'numeric' | undefined;
    /** The ✓'s accessible name and tooltip: «Перейменувати» for a rename, «Створити» for a new name. */
    checkLabel?: string | undefined;
    /** The field stays in its row: a save and Esc keep the focus in it, and Esc on a name nobody changed is the row's. */
    keepFocus?: boolean;
    /** Whether a (trimmed) name is another thing's; while it is, the field says so in place and does not save. */
    taken?: ((name: string) => boolean) | undefined;
    /** A draft beside the field waits for a save: the ✓ shows and saves, the name is in the secondary tone. */
    pending?: boolean;
  }>(),
  {
    taken: undefined,
    spread: false,
    autofocus: false,
    saveOnBlur: false,
    placeholder: undefined,
    inputmode: undefined,
    keepFocus: false,
    pending: false,
  },
);

const checkShown = computed(() => props.checkLabel ?? w().web.shared.ui.rename);

const emit = defineEmits<{
  /** An edit ended: saved, dropped by Esc, or left by a click away. */
  close: [];
  /** Esc was pressed while a save ran, and the name is stored now: what Esc would do on a field at rest (a row steps back) is due. */
  leave: [];
}>();

const slots = useSlots();
const input = ref<HTMLInputElement | null>(null);
/** The text being typed; null at rest (the stored name shows). */
const typed = ref<string | null>(null);
const saving = ref(false);
/** Esc came while a save was running: the field leaves once the name is stored. */
let escapeAsked = false;

const shown = computed(() => typed.value ?? props.name);
/** What the mirror measures: the text, or the placeholder while there is none (the empty field is as wide as it). */
const measured = computed(() => (shown.value === '' ? (props.placeholder ?? '') : shown.value));
/** The name as it stands, trimmed: the stored one until something is typed. */
const trimmed = computed(() => (typed.value ?? props.name).trim());
const dirty = computed(() => trimmed.value !== '' && trimmed.value !== props.name);
/** Something waits for a save: the typed name, or the draft beside the field. */
const armed = computed(() => dirty.value || (props.pending && trimmed.value !== ''));
/** The typed name is another thing's: nothing is stored while it stands. */
const clash = computed(() => dirty.value && props.taken?.(trimmed.value) === true);

/** Ends the edit at the end of an act (a save, Esc): the field gives up the focus, unless it stays in its row. */
function finish(): void {
  end();
  if (!props.keepFocus) {
    input.value?.blur();
  }
}

function end(): void {
  typed.value = null;
  // the render that follows may find nothing to patch (typed and dropped within one frame): the input shows the name now
  if (input.value !== null) {
    input.value.value = props.name;
  }
  emit('close');
}

async function apply(leaving = false): Promise<void> {
  if (saving.value) {
    return;
  }
  if (!armed.value) {
    // Enter on the name as it stands has nothing to store: the field closes (an empty draft stays, waiting for a name)
    if (trimmed.value === props.name) {
      finish();
    }
    return;
  }
  if (clash.value) {
    return;
  }
  saving.value = true;
  escapeAsked = false;
  // the caller says why it refused (a toast); a rejection is a refusal too
  const stored = await props
    .save(trimmed.value)
    .catch(() => false)
    .finally(() => {
      saving.value = false;
    });
  if (stored) {
    finish();
    if (escapeAsked) {
      emit('leave');
    }
  } else if (leaving) {
    end();
  } else {
    input.value?.focus();
  }
}

function onInput(event: Event): void {
  typed.value = (event.target as HTMLInputElement).value;
}

function onFocus(): void {
  typed.value ??= props.name;
  void nextTick(() => input.value?.select());
}

function onBlur(): void {
  // a typed name that was not applied is dropped (or saved, with `saveOnBlur`); the ✓ keeps the focus on mousedown so its click still lands.
  // The window losing focus (Alt+Tab, a native dialog) is not a leave: the browser gives the input back on return, and `onFocus` keeps `typed`
  if (typed.value === null || saving.value || !focusLeft()) {
    return;
  }
  if (props.saveOnBlur && dirty.value && !clash.value) {
    void apply(true);
  } else {
    end();
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (isEnter(event)) {
    event.preventDefault();
    void apply();
  } else if (isEscape(event)) {
    if (saving.value) {
      // Esc straight after Enter or ✓: what was typed is on its way to the store, so it is not dropped; the field asks to leave once it is stored
      event.preventDefault();
      event.stopPropagation();
      escapeAsked = true;
      return;
    }
    if (props.keepFocus && shown.value === props.name) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    finish();
  }
}

onMounted(() => {
  if (props.autofocus) {
    input.value?.focus();
  }
});

defineExpose({
  /** Focuses the input (and selects the name). */
  focus: () => {
    input.value?.focus();
  },
});
</script>

<template>
  <span
    class="c-name-field"
    :class="[
      `c-name-field_${text}`,
      {
        'c-name-field_spread': spread,
        'c-name-field_pending': pending,
        'c-name-field_armed': armed,
      },
    ]"
  >
    <span class="c-name-field__box" :data-value="measured">
      <input
        ref="input"
        class="c-name-field__input"
        :value="shown"
        size="1"
        :maxlength="maxlength"
        :aria-label="label"
        :aria-invalid="clash ? 'true' : undefined"
        :placeholder="placeholder"
        :inputmode="inputmode"
        autocomplete="off"
        spellcheck="false"
        @input="onInput"
        @focus="onFocus"
        @blur="onBlur"
        @keydown="onKeydown"
      />
    </span>
    <!-- what follows the name's text before the aside (the heading's chooser) -->
    <span v-if="slots.trail !== undefined" class="c-name-field__trail">
      <slot name="trail" />
    </span>
    <!-- the aside at rest; the ✓ while the draft differs: it stands inside the field's end (the field keeps its room while armed), so at rest it takes none -->
    <span class="c-name-field__slot">
      <span
        v-if="slots.aside !== undefined"
        class="c-name-field__aside"
        :class="{ 'c-name-field__aside_hidden': armed }"
        :aria-hidden="armed ? 'true' : undefined"
      >
        <slot name="aside" />
      </span>
      <c-icon-button
        class="c-name-field__check"
        :class="{ 'c-name-field__check_idle': !armed }"
        :aria-hidden="armed ? undefined : 'true'"
        :tabindex="armed ? undefined : -1"
        :primary="!clash"
        :icon="clash ? 'alert' : 'check'"
        :label="checkShown"
        :kbd="clash ? undefined : shortcutKeys('control.confirm')"
        :reason="clash ? w().common.nameTaken : undefined"
        @mousedown.prevent
        @click="() => void apply()"
      />
    </span>
  </span>
</template>

<style lang="sass" scoped>
.c-name-field
  // the ✓ stands in the field's own room at its end
  position: relative
  display: inline-flex
  align-items: baseline
  gap: space(2)
  min-width: 0
  max-width: 100%

// the row's look: the line is the field's, the aside and the ✓ stand at its right edge
.c-name-field_spread
  display: flex
  flex: 1
  align-items: center

// the grid mirror: the box is as wide as the text in its one cell, the input fills the cell
.c-name-field__box
  display: inline-grid
  grid-template-columns: minmax(0, 1fr)
  min-width: 0
  overflow: hidden
  // the caret's room at the end of the text (a trailing space was a whole space too wide before the count)
  padding-right: size(ring)

.c-name-field__box::after
  content: attr(data-value)
  grid-area: 1 / 1
  visibility: hidden
  white-space: pre

.c-name-field_body .c-name-field__box::after
  +text(body)

.c-name-field_title .c-name-field__box::after
  +text(title)

.c-name-field__input
  grid-area: 1 / 1
  // `size="1"` keeps the input's own width (about 20 characters by default) out of the cell: only the mirror sizes it
  min-width: 0

// a row that stands its ✓ in a square names the input's height too (`--name-field-input-h`), so the boxes of the line are one height
.c-name-field_body .c-name-field__input
  +field(body)
  padding: 0
  height: var(--name-field-input-h, #{lh(2)})

.c-name-field_title .c-name-field__input
  +field(title)
  padding: 0
  height: lh(3)

// at rest a name that does not fit ends in «…»; typing shows the caret's end
.c-name-field__input:not(:focus)
  text-overflow: ellipsis

// a draft beside the field waits for the ✓: the name steps down a tone
.c-name-field_pending .c-name-field__input
  +tone(2)

// what follows the name's text: the caret's room (the box's ring) is not a gap, so this begins where the text ends and the row's gap is measured from there
.c-name-field__trail
  display: flex
  flex: none
  align-items: center
  align-self: center
  margin-left: -(size(ring))

// the slot holds the aside at rest and is as wide as it, no wider; the ✓ is out of its flow (it stands in the room the armed field keeps at its
// end), so the name never moves when it shows. The slot stands apart from the name by the row's gap and, in a spread row, at the row's right edge
.c-name-field__slot
  display: grid
  flex: none
  align-items: center
  justify-items: start
  margin-left: auto

// a draft to save: the field keeps room at its end for the ✓ and the count gives its place up, so nothing beside the field moves
.c-name-field_armed
  padding-right: var(--name-field-check, #{row-h(icon-btn)})

.c-name-field_spread .c-name-field__slot
  justify-items: end

.c-name-field__aside
  display: flex
  align-items: center

.c-name-field__aside_hidden
  display: none

// the ✓ stands at the field's end, centred on its line
.c-name-field__check
  position: absolute
  top: 50%
  right: 0
  translate: 0 -50%
  +transition(opacity)

// no draft to save: the ✓ is there for the layout only
.c-name-field__check_idle
  opacity: 0
  pointer-events: none

// the nav row around it has a 12 px padding: the ✓ reaches the row's edge, level with the panel head's icon (`--name-field-reach`: a row that ends
// its ✓ elsewhere names the negative margin it reaches by)
.c-name-field_spread .c-name-field__check
  margin-right: var(--name-field-reach, #{-(space(3))})

// the row is 48 px on a touch screen and on the phone: so is the ✓ (the keyboard's Enter is the only other save); a row names its ✓'s square
// (`--name-field-check`, both sides)
.c-name-field_spread .c-name-field__check
  width: var(--name-field-check, #{row-h(icon-btn)})
  +touch
    height: var(--name-field-check, #{size(touch-target)})
  +phone
    height: var(--name-field-check, #{size(touch-target)})

.c-name-field__input::placeholder
  +tone(3)
</style>
