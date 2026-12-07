<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { isCut } from '../../lib/index.ts';
import CMenu from '../c-menu/index.vue';
import CTooltip from '../c-tooltip/index.vue';
import { itemsOf } from '../c-menu/menu-model.ts';
import CIcon from '../icons/c-icon/index.vue';

import type { MenuEntry } from '../c-menu/menu-model.ts';

/**
 * `<c-cell-select label="Модель" v-model="model" :entries="models" />` — a select as a borderless
 * cell: a small label over the value, a chevron in a 32 px trailing slot, the
 * whole cell clickable, a hover tint only. It opens the shared `c-menu` under itself: `single`
 * closes on a pick, `multi` stays open and shows the chosen labels joined by commas. An empty
 * value reads «немає»; `summary` replaces the chosen labels once something is chosen, even while
 * `entries` do not list them yet (a count, when the choices are shown elsewhere, like the LoRA chips). Attributes (the grid placement class) land
 * on the button, the root. Rows that cannot apply are left out of `entries`, not dimmed. `inline` is the same select as a chip in a
 * row of controls (the file rows of «Моделі», the quant): no label row, the chosen entry's icon (when it has one; a chip of entries with none draws none), the chosen label 13/500 in the secondary tone and a
 * `chevron-down`, as tall as its row (32 px where the row sets none) like the well's items beside it, the chevron as far from every edge as from the top (6 px), a hover tint
 * only. `filled` (with `inline`) is the same chip standing as a control beside other filled chips (the places row of the engine section): the
 * control fill at rest, lifted under the pointer and while the menu is open. A cell whose value is cut with «…» tells the full text in a tooltip (measured on mount, on a resize and when the value changes, so it is
 * current before the first hover; a whole value shows none). Its `label` is not drawn but names the control for a screen reader; `min-width` widens the menu for rows with a long `meta`.
 * `note` is a tertiary word at the right end of the label line; `hint` is the cell's state when it is not at rest, said by its tooltip and the tertiary tone of its value; `readonly` draws the value as a fact: a plain box with no chevron, menu or
 * hover tint. `disabled` is a choice that cannot be made now but may be later in the same view: `aria-disabled`, the tertiary tone, no
 * hover tint, still focusable (its `reason` is the tooltip, so the keyboard hears it too), and it opens no menu (an open one closes).
 */
const props = withDefaults(
  defineProps<{
    label: string;
    entries: readonly MenuEntry[];
    mode?: 'single' | 'multi';
    /** What an empty cell says. */
    emptyText?: string | undefined;
    /** What the cell says instead of the chosen labels (the choices are shown elsewhere). */
    summary?: string | undefined;
    /** Which cell edge the menu lines up with. */
    align?: 'start' | 'end';
    /** A chip in a row of controls: no label row (`label` is the accessible name), 32 px. */
    inline?: boolean;
    /** An `inline` select on the control fill, lifted under the pointer and while open (beside chips that stand the same). */
    filled?: boolean;
    /** The least width of the menu in px; the menu's own default when absent. */
    minWidth?: number | undefined;
    /** The menu is at least as wide as the cell and grows past it up to a maximum, wrapping only a longer label (a choice inside a dialog). */
    fit?: boolean;
    /** A word at the right end of the label line, tertiary: the state of what the cell holds («запускається»). */
    note?: string | undefined;
    /** The state of a cell that is not at rest, said by the cell alone: its tooltip (over a cut value's) and the tertiary tone of its value; no line, no word. */
    hint?: string | undefined;
    /** The value is shown and cannot be changed: no chevron, no menu, no hover tint (another device than this PC). */
    readonly?: boolean;
    /** The choice cannot be made now: dimmed, focusable, opens no menu. */
    disabled?: boolean;
    /** Why it is `disabled`: the tooltip's text, for the pointer and for the keyboard focus alike (the `inline` chip has no other tooltip). */
    reason?: string | undefined;
  }>(),
  {
    mode: 'single',
    summary: undefined,
    align: 'start',
    inline: false,
    filled: false,
    minWidth: undefined,
    fit: false,
    note: undefined,
    hint: undefined,
    readonly: false,
    disabled: false,
    reason: undefined,
  },
);

const emptyShown = computed(() => props.emptyText ?? w().web.entities.workspace.look.noIcons);

/** The chosen value (`single`) or values (`multi`). */
const model = defineModel<string | readonly string[] | null>({ default: null });
const emit = defineEmits<{
  /** An action row of the menu was picked. */
  action: [value: string];
}>();
defineSlots<{
  /** What stands in the 32 px trailing slot instead of the chevron (a state of the chosen value: «not here yet»); the cell is a button, so it holds no control of its own. */
  trailing?: () => unknown;
  /** A control of the owner at the top of the menu, above its rows (the «Модель» menu's filter well). */
  head?: () => unknown;
}>();

/** Whether the menu is open: the cell opens it by a click, a parent may open it (`v-model:open`). */
const open = defineModel<boolean>('open', { default: false });
const cell = ref<HTMLElement | null>(null);
const anchor = ref<HTMLElement | null>(null);
const valueEl = ref<HTMLElement | null>(null);
/** Whether the value is wider than its place (cut with «…»): only then the tooltip speaks. */
const cut = ref(false);

function measure(): void {
  cut.value = isCut(valueEl.value);
}

const chosen = computed<readonly string[]>(() => {
  if (model.value === null) {
    return [];
  }
  return typeof model.value === 'string' ? [model.value] : model.value;
});
/** The icon of the chosen entry of an `inline` chip, when the entry carries one. */
const chosenIcon = computed(() =>
  props.inline && chosen.value.length === 1
    ? itemsOf(props.entries).find((item) => item.value === chosen.value[0])?.icon
    : undefined,
);
const shown = computed(() => {
  const labels = itemsOf(props.entries)
    .filter((item) => chosen.value.includes(item.value))
    .map((item) => item.label);
  if (chosen.value.length > 0 && props.summary !== undefined) {
    return props.summary;
  }
  return labels.length === 0 ? emptyShown.value : labels.join(', ');
});
/** The tooltip: why a `disabled` cell is, else the whole value of a cell that cuts it (the `inline` chip shows nothing more). */
const tip = computed(() => {
  if (props.disabled && props.reason !== undefined) {
    return props.reason;
  }
  if (props.hint !== undefined) {
    return props.hint;
  }
  return cut.value && !props.inline ? shown.value : '';
});
const isEmpty = computed(() => chosen.value.length === 0 || shown.value === emptyShown.value);

// `cut` is kept current ahead of any event: c-tooltip arms on the first pointerover / focusin and bails out at once
// on an empty text, so a measure made in that same event would come a render too late.
let observer: ResizeObserver | null = null;
watch(shown, measure, { flush: 'post' });
watch(
  () => props.disabled,
  (now) => {
    if (now) {
      open.value = false;
    }
  },
);
onMounted(() => {
  anchor.value = cell.value;
  measure();
  if (valueEl.value !== null && typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure);
    observer.observe(valueEl.value);
  }
});
onBeforeUnmount(() => {
  observer?.disconnect();
});
</script>

<template>
  <component
    :is="readonly ? 'div' : 'button'"
    ref="cell"
    class="c-cell-select"
    :class="[
      inline ? 'c-cell-select_inline' : 'c-cell-select_cell',
      {
        'c-cell-select_open': open,
        'c-cell-select_filled': inline && filled,
        'c-cell-select_readonly': readonly,
        'c-cell-select_disabled': disabled,
      },
    ]"
    :type="readonly ? undefined : 'button'"
    :aria-haspopup="readonly ? undefined : 'menu'"
    :aria-expanded="readonly ? undefined : open"
    :aria-disabled="disabled || undefined"
    :aria-label="inline ? label : undefined"
    @click="open = !readonly && !disabled && !open"
  >
    <template v-if="inline">
      <c-icon
        v-if="chosenIcon !== undefined"
        class="c-cell-select__icon"
        :name="chosenIcon"
        data-testid="cell-select-icon"
      />
      <span class="c-cell-select__chosen">{{ shown }}</span>
      <c-icon class="c-cell-select__chevron" name="chevron-down" />
    </template>
    <template v-else>
      <span class="c-cell-select__head">
        <span class="c-cell-select__label">{{ label }}</span>
        <span v-if="note" class="c-cell-select__note">{{ note }}</span>
      </span>
      <span
        ref="valueEl"
        class="c-cell-select__value"
        :class="{ 'c-cell-select__value_empty': isEmpty || hint !== undefined }"
      >
        {{ shown }}
      </span>
      <span v-if="!readonly" class="c-cell-select__trailing"
        ><slot name="trailing"><c-icon name="chevron-down" /></slot
      ></span>
    </template>
    <c-tooltip :target="cell" :text="tip" />
    <c-menu
      v-if="!readonly"
      v-model:open="open"
      v-model="model"
      :anchor="anchor"
      :entries="entries"
      :mode="mode"
      :align="align"
      :fit="fit"
      v-bind="minWidth === undefined ? {} : { minWidth }"
      @action="emit('action', $event)"
    >
      <template v-if="$slots.head" #head><slot name="head" /></template>
    </c-menu>
  </component>
</template>

<style lang="sass" scoped>
.c-cell-select_cell
  +cell

.c-cell-select_open
  background: var(--row-hover)

// the chip look: 32 px like the well's items it stands beside, the 20 px chevron 6 px from the top and the bottom, 8 px from the right edge
.c-cell-select_inline
  +chip
  gap: space(.5)
  height: row-h(control-sm)
  padding: 0 space(2)
  cursor: pointer
  +tone(2)
  +can-hover
    &:hover
      +tone(1)
  &:focus-visible
    +focus-ring(true)

.c-cell-select_inline.c-cell-select_open
  +tone(1)

// on the control fill like a chip beside it; the open state keeps the lifted fill (after the rules above, so it outranks them)
.c-cell-select_inline.c-cell-select_filled
  +control-fill
  &.c-cell-select_open
    background: var(--control-hover)

.c-cell-select__chosen
  font-variant-numeric: tabular-nums
  white-space: nowrap

.c-cell-select__chevron,
.c-cell-select__icon
  flex: none

.c-cell-select_readonly
  cursor: default
  +still

// the label line: the label, and the note pushed to the right edge over the trailing slot
.c-cell-select__head
  display: flex
  grid-area: label
  grid-column: 1 / -1
  align-items: baseline
  min-width: 0

.c-cell-select__label
  flex: none
  white-space: nowrap
  +text(label)

.c-cell-select__note
  +cell-facts

.c-cell-select__value
  +cell(value)

.c-cell-select__value_empty
  +tone(3)

.c-cell-select__trailing
  +cell(trailing)

.c-cell-select_open .c-cell-select__trailing
  +tone(1)

// a choice that cannot be made now: no hover tint, no pointer cursor, the tertiary tone all through
.c-cell-select_disabled,
.c-cell-select_disabled.c-cell-select_open
  cursor: default
  background: none
  +tone(3)

.c-cell-select_disabled .c-cell-select__label,
.c-cell-select_disabled .c-cell-select__value
  +tone(3)

+can-hover()
  .c-cell-select_cell:hover .c-cell-select__trailing
    +tone(1)
  .c-cell-select_disabled:hover
    background: none
    +tone(3)
  .c-cell-select_disabled.c-cell-select_cell:hover .c-cell-select__trailing
    +tone(3)
</style>
