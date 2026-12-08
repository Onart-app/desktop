<script lang="ts">
let sequence = 0;
</script>

<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, onBeforeUnmount, ref, useSlots } from 'vue';

import {
  DEAD_REASONS,
  noteKeyUsed,
  recordAct,
  shortcutOf,
  swapFlips,
  useActStore,
} from '../../lib/index.ts';
import { pressAct } from '../c-toast-host/act-press.ts';
import CIconButton from '../c-icon-button/index.vue';
import { clearedRow, takesKey } from './clear-memory.ts';

import type { ClearMemory } from './clear-memory.ts';

/**
 * `<c-field v-model="prompt" label="Промт" multiline size="prompt" />` — a text field with no
 * background, border or radius in any state. Focus shows the caret; the label
 * never gets brighter than the content, so once there is text it steps down to the tertiary
 * tone. A clear × sits inside a field that has text and takes no space otherwise. The label sits
 * 4 px above the value, like a parameter cell's. The `trailing` slot puts one 32 px control at the
 * right edge on the value line of a one-line field instead of the ×, e.g. the seed's lock: `<c-field v-model="seed"
 * label="Сид" numeric :muted="fixed"><template #trailing><c-icon-button icon="lock-open" …
 * /></template></c-field>`. `muted` reads the value in the secondary tone (a fixed seed). Keyboard
 * listeners on the component fire for the inner input (the events bubble). A multiline field grows with
 * its text (past 300 px it scrolls, unless `grow`: no cap and no scrollbar of its own, for a field inside a scroller); `caret()` and `setCaret()` (exposed) read and place the caret, for inserting text at it.
 * `cell` makes a one-line field a parameter cell (the seed): the same anatomy as
 * `c-cell-select` — the label over the value, a 32 px trailing slot beside the value, a hover tint,
 * a press anywhere on it focuses the input — with the value typed instead of picked. `secret` masks the
 * characters (`type="password"`) for an API key (`revealed` shows them for now: an eye in the `trailing` slot). `clear-label` renames the × (its tooltip). `readonly` shows the value without editing and without the ×. `clear-on-focus` shows the × only while the field (or the × itself) has focus.
 * A `cell` has no hover fill, like every text field (only a select cell is tinted). A cell's `state` slot is a status mark (an icon with its tooltip) before the × or the trailing control, never in their place. Its `facts` slot is a one-line note
 * on the label line, pushed to the right edge in the tertiary tone (`+cell-facts`): «Задано під
 * час запуску», «Зʼєднано, 2 моделі». The label and the note wrap together, so a long note drops under the label instead of
 * widening the row; nothing is reserved when the slot is empty.

 * The × is an act of the history: it records the row «Очищено: <clear-name>» (no toast; the history icon's dot is its
 * feedback), and until the next typing or the focus leaving, Ctrl+Z in the field rolls it back and Ctrl+Y clears again (the browser's
 * own undo is empty once a script wrote the value). `clear-row="false"` where the owner records the act itself (the comment): the
 * field then takes the first row recorded since the ×. A `secret` records nothing. A row the field made dies with it.
 */
const props = withDefaults(
  defineProps<{
    /** The small label above the field; without it the placeholder names the field. */
    label?: string | undefined;
    /** A short noun: «Промт», «Негатив». */
    placeholder?: string;
    /** A textarea instead of a one-line input. */
    multiline?: boolean;
    rows?: number;
    /** Body text is 14 px, the prompt 15. */
    size?: 'body' | 'prompt';
    /** Show the clear × while there is text. */
    clearable?: boolean;
    maxlength?: number | undefined;
    /** Digits with tabular figures (a seed). */
    numeric?: boolean;
    /** The value in the secondary tone instead of the primary (a fixed seed). */
    muted?: boolean;
    /** Lay a one-line field out as a parameter cell, like `c-cell-select`. */
    cell?: boolean;
    /** A cell whose trailing slot holds a row of actions (a one-field form: the eye, «Скасувати», «Зберегти»): the trailing
     * column is as wide as they are and the value gives way. */
    actions?: boolean;
    /** A secret (an API key): the characters are masked and the browser is told not to save or fill it. */
    secret?: boolean;
    /** A `secret` whose characters are shown for now (the eye): still a secret, so the browser is still told not to save or fill it. */
    revealed?: boolean;
    /** The × shows only while the field has focus (a port cell: at rest it would sit under the modal's ×). */
    clearOnFocus?: boolean;
    /** The clear × 's accessible name and tooltip («Видалити коментар» where clearing deletes something). */
    clearLabel?: string;
    /** Shown but not editable (a folder while it moves): no clear ×, the text can still be selected and copied. */
    readonly?: boolean;
    /** A multiline field with no `max-height` and no scroller of its own: it grows with its text inside its parent's scroller (one scrollbar per area). */
    grow?: boolean;
    /** A multiline field that takes all the height its parent gives (a flex column): the text scrolls inside it only past that height. */
    fill?: boolean;
    /** The × records a row of the history (default); `false` where the owner records the act (a `secret` never does). */
    clearRow?: boolean;
    /** What the row calls the field («Очищено: Промт»); the label, else the placeholder. */
    clearName?: string | undefined;
  }>(),
  {
    label: undefined,
    placeholder: '',
    multiline: false,
    rows: 3,
    size: 'body',
    clearable: true,
    maxlength: undefined,
    numeric: false,
    muted: false,
    cell: false,
    secret: false,
    revealed: false,
    clearOnFocus: false,
    readonly: false,
    grow: false,
    fill: false,
    clearRow: true,
    clearName: undefined,
  },
);

const model = defineModel<string>({ default: '' });
const emit = defineEmits<{
  /** The × was pressed (the value is already empty). */
  clear: [];
}>();

sequence += 1;
const uid = `c-field-${sequence}`;
const input = ref<HTMLInputElement | HTMLTextAreaElement | null>(null);
const filled = computed(() => model.value !== '');
const slots = useSlots();
// the slots are read at each render, never cached in a computed: a slot behind a `v-if` can appear after the first render
const hasTrailing = (): boolean => slots.trailing !== undefined;
// one trailing control per field: a `trailing` slot takes the place of the ×
const focused = ref(false);
function onFocusout(): void {
  focused.value = false;
  forget();
}
const showClear = (): boolean =>
  props.clearable &&
  filled.value &&
  !hasTrailing() &&
  !props.readonly &&
  (!props.clearOnFocus || focused.value);
const reserveEdge = (): boolean =>
  !props.cell && !props.readonly && (props.clearable || hasTrailing());

function focus(): void {
  input.value?.focus();
}

/** A press on the cell's own padding (not on the input or the trailing control) lands in the input. */
function onSelfClick(): void {
  if (props.cell) {
    focus();
  }
}

/** What the last × remembers (see {@link ClearMemory}); null once the user types or the focus leaves. */
let cleared: ClearMemory | null = null;
/** The rows this field made; they die with it. */
const made: string[] = [];

function clear(): void {
  const previous = model.value;
  // read before the write and the event: an owner may record its row at once
  const seen = new Set(useActStore().rows.map((row) => row.id));
  model.value = '';
  emit('clear');
  focus();
  if (props.secret) {
    return;
  }
  if (!props.clearRow) {
    cleared = { seen };
    return;
  }
  const name = props.clearName ?? (props.label || props.placeholder);
  const id = recordAct({
    label:
      name === '' ? w().web.shared.ui.field.cleared : w().web.shared.ui.field.clearedNamed(name),
    mark: 'prompt',
    ...swapFlips(previous, {
      read: () => model.value,
      write: (value) => {
        model.value = value;
      },
    }),
  });
  made.push(id);
  cleared = { own: id };
}

/** Typing ends the memory of the ×: from then on the browser's own undo has the text. */
function forget(): void {
  cleared = null;
}

/** Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y right after a ×: the journal's when the ×'s row is the next to go or come back, else the browser's. */
function onKeydown(event: KeyboardEvent): void {
  if (cleared === null || event.repeat) {
    return;
  }
  const id = shortcutOf(event, 'act');
  if (id === null) {
    return;
  }
  const direction = id === 'window.act-undo' ? 'undo' : 'redo';
  const rows = useActStore().rows;
  const row = clearedRow(rows, cleared);
  if (row !== undefined && takesKey(direction, rows, row, Date.now())) {
    event.preventDefault();
    noteKeyUsed(id);
    void pressAct(direction);
  }
}

onBeforeUnmount(() => {
  for (const id of made) {
    useActStore().markDead(id, DEAD_REASONS.gone);
  }
});

/** The caret or selection of the inner input; the end of the text while it was never focused. */
function caret(): { start: number; end: number } {
  const end = model.value.length;
  return { start: input.value?.selectionStart ?? end, end: input.value?.selectionEnd ?? end };
}

/** Focuses the input and puts the caret at `position`. */
function setCaret(position: number): void {
  focus();
  input.value?.setSelectionRange(position, position);
}

/** Focuses the input with all its text selected, so typing replaces it. */
function selectAll(): void {
  focus();
  input.value?.select();
}

defineExpose({ focus, caret, setCaret, selectAll });
</script>

<template>
  <div
    class="c-field"
    :class="[
      `c-field_${size}`,
      {
        'c-field_filled': filled,
        'c-field_numeric': numeric,
        'c-field_muted': muted,
        'c-field_cell': cell,
        'c-field_actions': actions,
        'c-field_fill': fill,
        'c-field_state': $slots.state !== undefined,
      },
    ]"
    @click.self="onSelfClick"
    @focusin="focused = true"
    @focusout="onFocusout"
  >
    <div v-if="label || $slots.facts" class="c-field__heading">
      <label v-if="label" class="c-field__label" :for="uid">{{ label }}</label>
      <span v-if="$slots.facts" class="c-field__facts" data-testid="field-facts"
        ><slot name="facts"
      /></span>
    </div>
    <div class="c-field__control" :class="{ 'c-field__control_edge': multiline && reserveEdge() }">
      <textarea
        v-if="multiline"
        :id="uid"
        ref="input"
        v-model="model"
        class="c-field__input c-field__input_multiline"
        :class="{ 'c-field__input_grow': grow }"
        :placeholder="placeholder"
        :rows="rows"
        :maxlength="maxlength"
        :readonly="readonly"
        :aria-label="label ? undefined : placeholder"
        spellcheck="false"
        @input="forget"
        @keydown="onKeydown"
      />
      <input
        v-else
        :id="uid"
        ref="input"
        v-model="model"
        class="c-field__input"
        :class="{ 'c-field__input_clearable': reserveEdge() }"
        :type="secret && !revealed ? 'password' : 'text'"
        :placeholder="placeholder"
        :maxlength="maxlength"
        :aria-label="label ? undefined : placeholder"
        :autocomplete="secret ? 'new-password' : 'off'"
        :readonly="readonly"
        spellcheck="false"
        @input="forget"
        @keydown="onKeydown"
      />
      <span v-if="$slots.state" class="c-field__state"><slot name="state" /></span>
      <c-icon-button
        v-if="showClear()"
        class="c-field__clear"
        icon="close"
        :label="clearLabel ?? w().common.clear"
        @mousedown.prevent
        @click="clear"
      />
      <span v-if="hasTrailing()" class="c-field__trailing"><slot name="trailing" /></span>
    </div>
  </div>
</template>

<style lang="sass" scoped>
.c-field
  display: flex
  flex-direction: column
  min-width: 0

// the label (and, in a cell, its note) sit on one line; outside a cell there is no note and the wrapper adds no box
.c-field__heading
  display: contents

// no gap: the input's own 4 px padding is the space under the label, like a cell's
// a label never gets brighter than the content: once there is text it steps down
.c-field__label
  +text(label)

.c-field_filled .c-field__label
  +tone(3)

.c-field__control
  position: relative
  min-width: 0

.c-field__input
  +field

.c-field_prompt .c-field__input
  +text(body)

// a cell: the grid, the label, the value and the trailing slot of `+cell`, the input as the value. A text field has no
// fill in any state, so the cell's hover tint goes; the label line spans the trailing column, where the note ends
.c-field_cell
  +cell
  grid-template-areas: 'label label' 'value trailing'
  cursor: text
  +still

// a one-field form: its actions take the trailing column at their own width; the value shrinks first
.c-field_cell.c-field_actions
  grid-template-columns: minmax(0, 1fr) auto

// the label and the note wrap together
.c-field_cell .c-field__heading
  display: flex
  grid-area: label
  flex-wrap: wrap
  align-items: center
  min-width: 0

.c-field_cell .c-field__label
  +cell(label)

.c-field__facts
  +cell-facts

.c-field_cell .c-field__control
  display: contents

.c-field_cell .c-field__input
  grid-area: value
  padding: 0
  +text(value, 1)
  +truncate
  // an empty cell reads as not entered: the regular weight, one ink step below the other placeholders
  &::placeholder
    color: placeholder-ink()
    font-weight: fw(regular)

// the 32 px button sits in the 20 px trailing row without making the row taller: it overhangs by the difference
$button-overhang: -((size(icon-btn) - size(icon)) * .5)

.c-field_cell .c-field__trailing
  position: static
  grid-area: trailing
  align-items: center
  justify-content: center
  margin: $button-overhang 0
  transform: none

// a cell with a `state` slot: the status mark takes a column of its own before the trailing one, so the × (or the trailing control) keeps its place at the edge
.c-field_cell.c-field_state
  grid-template-columns: minmax(0, 1fr) auto size(icon-btn)
  grid-template-areas: 'label label label' 'value state trailing'

.c-field__state
  display: flex
  grid-area: state
  align-items: center
  align-self: center

// in the flow, yet its own box: the phone's touch layer around the × is measured from it, so it never spreads over the cells beside
.c-field_cell .c-field__clear
  position: relative
  inset: auto
  grid-area: trailing
  align-self: center
  margin: $button-overhang 0
  transform: none

.c-field_numeric .c-field__input
  font-variant-numeric: tabular-nums

.c-field_muted .c-field__input,
.c-field__input[readonly]
  +tone(2)

.c-field__input_multiline
  min-height: space(10)
  max-height: size(field-max-h)
  overflow-y: auto
  +custom-scroll
  // grows with the text where the browser can (Chromium); the rows give the least height
  field-sizing: content

// grow: the parent scrolls, the field never does
.c-field__input_grow
  max-height: none
  overflow-y: hidden

// fill: the field is as high as its parent lets it be and its text scrolls inside
.c-field_fill
  flex: 1
  min-height: 0

.c-field_fill .c-field__control
  flex: 1
  min-height: 0

.c-field_fill .c-field__input_multiline
  height: 100%
  max-height: none
  field-sizing: fixed
  resize: none

// room for the clear × so the text never runs under it and nothing shifts when it appears
.c-field__input_clearable
  padding-right: size(icon-btn)

// a multiline field scrolls: the room for the × or the trailing control is the control's own padding,
// outside the textarea, so its scrollbar stands left of that column instead of under the button (the user asked for this)
.c-field__control_edge
  padding-right: size(icon-btn)

.c-field__clear
  position: absolute
  top: 50%
  right: 0
  transform: translateY(-50%)

// the trailing control is centred on the value line of a one-line field, flush with the right edge
.c-field__trailing
  position: absolute
  top: 50%
  right: 0
  display: flex
  transform: translateY(-50%)

// a multiline field: both stay at the first line, not floating mid-text
.c-field__control_edge .c-field__clear,
.c-field__control_edge .c-field__trailing
  top: 0
  transform: none
</style>
