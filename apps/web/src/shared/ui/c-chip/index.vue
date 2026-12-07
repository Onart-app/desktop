<script setup lang="ts">
import { w } from '../../i18n/index.ts';
import { computed, nextTick, ref, watch } from 'vue';

import { focusLeft, shortcutPressed } from '../../lib/index.ts';
import CIconButton from '../c-icon-button/index.vue';
import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';

import type { IconName } from '../icons/registry.ts';

/**
 * `<c-chip label="Мінімалізм" icon="folder" @select="…" />` — a plain chip: no fill and no
 * border, a 12 / 400 label, an optional icon or thumbnail, a hover layer only. The chip is a button: click emits
 * `select`. `attached` (a reference image, a LoRA) leads with its thumbnail and keeps an always-visible × in its own
 * layout; it emits `remove` on that × and on Del. `meta` is a small value after the label in the
 * secondary tone (a LoRA's strength); `meta-editable` makes a press on the chip edit that value in place
 * (a short input, Enter or a click away applies it as `meta-change`, Esc drops it); `muted` steps the whole chip down to the tertiary tone (a reference
 * that the mode does not use). `hint` is the tooltip of the body: the whole text a chip stands for when its label is only a
 * name or a cut (a trigger word's whole phrase); `quiet` draws the icon (`icon`) or the whole chip
 * (`all`) in the secondary tone at rest, so a navigation chip does not outweigh the words beside it; `tall` makes the body a
 * 48 px touch target on a phone (the label keeps its size). `tag` fills the chip like the catalog's filter tags (`c-filter-tag`),
 * for a chip that stands in a row of its own as an object (the chosen LoRAs). The saved prompts have no chip: they are rows of the
 * bookmark menu.
 */
/** A hint longer than this many lines is cut with «…». */
const HINT_LINES = 5;

const props = withDefaults(
  defineProps<{
    label: string;
    variant?: 'plain' | 'attached';
    icon?: IconName | undefined;
    /** A thumbnail URL (an `attached` chip's reference). */
    thumb?: string | undefined;
    /** A small value after the label, e.g. `0,75`. */
    meta?: string | undefined;
    /** A press on the chip types a new `meta` in place instead of only emitting `select`. */
    metaEditable?: boolean;
    /** Tertiary tone: present but not in use. */
    muted?: boolean;
    /** The pressable body's accessible name when the label alone does not say what it does (a trigger folder: «Тригери «X»»). */
    ariaLabel?: string | undefined;
    /** A tooltip with the whole text behind the label; it never shows on touch. */
    hint?: string | undefined;
    /** Secondary tone at rest: the `icon` only, or the `all` chip; the primary tone returns on hover and focus. */
    quiet?: 'icon' | 'all' | undefined;
    /** A 48 px tall body on a phone. */
    tall?: boolean;
    /** The filled look of a catalog's filter tag. */
    tag?: boolean;
  }>(),
  {
    variant: 'plain',
    icon: undefined,
    thumb: undefined,
    meta: undefined,
    metaEditable: false,
    muted: false,
    ariaLabel: undefined,
    hint: undefined,
    quiet: undefined,
    tall: false,
    tag: false,
  },
);

const emit = defineEmits<{
  /** The chip was pressed; the click tells Shift from a plain press (a saved prompt replaces on Shift). */
  select: [event: MouseEvent];
  remove: [];
  /** The typed `meta`, never empty and never the old one; the parent parses it. */
  'meta-change': [text: string];
}>();

const body = ref<HTMLElement | null>(null);
const editingMeta = ref(false);
const rootClass = computed(() => [
  `c-chip_${props.variant}`,
  {
    'c-chip_muted': props.muted,
    'c-chip_tall': props.tall,
    'c-chip_tag': props.tag,
    [`c-chip_quiet-${props.quiet ?? ''}`]: props.quiet !== undefined,
  },
]);
const hinted = computed(() => props.hint !== undefined && props.hint !== '');
const metaDraft = ref('');
const metaInput = ref<HTMLInputElement | null>(null);

async function startMetaEdit(): Promise<void> {
  metaDraft.value = props.meta ?? '';
  editingMeta.value = true;
  await nextTick();
  metaInput.value?.focus();
  metaInput.value?.select();
}

/** While the value is typed, a change of `meta` from outside (the wheel over a clicked chip) shows in the input at once, so the blur does not undo it. */
watch(
  () => props.meta,
  (meta) => {
    if (editingMeta.value) {
      metaDraft.value = meta ?? '';
    }
  },
);

/** Enter and Esc end typing and hand the focus to the chip's own button; a blur (a click elsewhere) leaves it where the click put it. */
async function finishMetaEdit(commit: boolean, refocus = false): Promise<void> {
  if (!editingMeta.value) {
    return;
  }
  editingMeta.value = false;
  const text = metaDraft.value.trim();
  if (commit && text !== '' && text !== props.meta) {
    emit('meta-change', text);
  }
  if (refocus) {
    await nextTick();
    body.value?.focus();
  }
}

/** A blur of the meta field commits only when the focus really left; the window losing it keeps the edit open and sends nothing. */
function onMetaBlur(event: FocusEvent): void {
  if (focusLeft(event)) {
    void finishMetaEdit(true);
  }
}

function onClick(event: MouseEvent): void {
  if (editingMeta.value) {
    return;
  }
  if (props.metaEditable && props.meta !== undefined) {
    void startMetaEdit();
  }
  emit('select', event);
}

function onKeydown(event: KeyboardEvent): void {
  if (props.variant === 'attached' && shortcutPressed(event, 'chip') === 'generate.chip-remove') {
    event.preventDefault();
    emit('remove');
  }
}
</script>

<template>
  <span class="c-chip" :class="rootClass">
    <component
      :is="editingMeta ? 'span' : 'button'"
      ref="body"
      class="c-chip__body"
      :type="editingMeta ? undefined : 'button'"
      :aria-label="ariaLabel"
      @click="onClick"
      @keydown="onKeydown"
    >
      <img v-if="thumb" class="c-chip__thumb" :src="thumb" alt="" />
      <c-icon v-else-if="icon" :name="icon" />
      <span class="c-chip__label">{{ label }}</span>
      <input
        v-if="editingMeta"
        ref="metaInput"
        v-model="metaDraft"
        class="c-chip__meta-input"
        :aria-label="w().web.shared.ui.chip.valueOf(label)"
        enterkeyhint="done"
        autocomplete="off"
        @click.stop
        @keydown.stop
        @keydown.enter.prevent="finishMetaEdit(true, true)"
        @keydown.esc.prevent="finishMetaEdit(false, true)"
        @blur="onMetaBlur"
      />
      <span v-else-if="meta" class="c-chip__meta">{{ meta }}</span>
    </component>
    <c-tooltip v-if="hinted && hint" :target="body" :text="hint" :lines="HINT_LINES" />
    <c-icon-button
      v-if="variant === 'attached'"
      class="c-chip__remove"
      icon="close"
      size="compact"
      :label="w().web.shared.ui.remove"
      @click="emit('remove')"
    />
  </span>
</template>

<style lang="sass" scoped>
.c-chip
  display: inline-flex
  flex: none
  align-items: center
  max-width: 100%
  +squircle(sm)
  +transition(background-color)
  +hover-layer

// a tag chip looks like a catalog filter tag (one mixin) and keeps its fill under the pointer; its body stays clear in every state, also while its
// value is typed (no box in the box)
.c-chip_tag
  +filter-tag
  +still(var(--control))

.c-chip_tag .c-chip__body
  +still
  +filter-tag(text-start)

.c-chip__body
  +chip
  min-width: 0
  max-width: 100%

.c-chip__thumb
  flex: none
  width: size(thumb)
  height: size(thumb)
  object-fit: cover
  +squircle(xs)

.c-chip__label
  min-width: 0

// the value takes its real width (the sign only when it is negative): a chip that gains or loses a sign moves the chips after it
.c-chip__meta
  font-variant-numeric: tabular-nums
  +text(small-value, 2)

.c-chip_muted .c-chip__body
  +tone(3)

.c-chip_muted .c-chip__thumb
  opacity: .45

// quiet: the icon (the label stays primary), or the whole chip, rests in the secondary tone and returns to primary under the pointer or the keys
.c-chip_quiet-icon .c-chip__body,
.c-chip_quiet-all .c-chip__body
  +tone(2)

.c-chip_quiet-icon .c-chip__label
  +tone(1)

.c-chip_quiet-icon .c-chip__body:focus-visible,
.c-chip_quiet-all .c-chip__body:focus-visible
  +tone(1)

+can-hover()
  .c-chip_quiet-icon:hover .c-chip__body,
  .c-chip_quiet-all:hover .c-chip__body
    +tone(1)

// a finger needs 48 px; the label keeps its size
.c-chip_tall .c-chip__body
  +phone
    height: size(touch-target)

// the value of a chip is typed in place, at the size and weight it is read in
.c-chip__meta-input
  field-sizing: content
  min-width: space(6)
  max-width: size(tooltip-max-w)
  padding: 0
  outline: none
  background: none
  caret-color: text-ink(1)
  font-variant-numeric: tabular-nums
  +text(small-value)

// the × of an attached chip is part of its layout, always visible
.c-chip__remove
  flex: none
</style>
