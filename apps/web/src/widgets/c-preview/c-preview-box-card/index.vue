<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { LAYOUT_BOX_WORDS_MAX } from '@onart/contracts';

import { shortcutKeys, shortcutPressed } from '../../../shared/lib/index.ts';
import { CField, CIconButton, CKbd, CSegmented } from '../../../shared/ui/index.ts';
import { BOX_COLOURS } from '../area-boxes.ts';

import type { LayoutBox } from '@onart/contracts';
import type { AreaBoxes } from '../use-area-boxes.ts';

/** The viewer's words, read in the current language. */
const t = () => w().web.widgets.cPreview.area;

/**
 * `<c-preview-box-card :boxes :index />` — the card of one layout box, by the box on the PC and a sheet at the foot of the phone: its number, its
 * kind («Текст» the exact words to write, «Об'єкт» the description of what stands there), its delete, its words (focused as the card opens) and
 * its colour (three swatches and none). Enter, Esc and a press anywhere outside it close it; a box left with no words goes with the card.
 * The owner places the card; this draws it and writes what is typed straight into the box.
 */
const props = defineProps<{
  boxes: AreaBoxes;
  /** The box the card is about (its place in the list, from 0). */
  index: number;
  /** A sheet at the screen's foot across its width (the phone), not a card of its own width by the box. */
  sheet?: boolean;
}>();

const root = ref<HTMLElement | null>(null);
const box = computed<LayoutBox | undefined>(() => props.boxes.list.value[props.index]);
/** The box's number as the person counts it, from 1. */
const number = computed(() => props.index + 1);

const KINDS = computed(
  () =>
    [
      { value: 'text', icon: 'box-text', label: t().boxText },
      { value: 'object', icon: 'box-object', label: t().boxObject },
    ] as const,
);

const COLOURS = computed(() => [
  { value: BOX_COLOURS[0], name: t().colourYellow },
  { value: BOX_COLOURS[1], name: t().colourTeal },
  { value: BOX_COLOURS[2], name: t().colourRed },
]);

/** The words field takes the focus (as the card opens, and back after a press on the kind or a colour, so Enter and Esc stay the card's). */
function focusWords(): void {
  root.value?.querySelector('textarea')?.focus();
}

function setKind(value: string): void {
  props.boxes.change(props.index, { kind: value === 'object' ? 'object' : 'text' });
  focusWords();
}

/** A press on a swatch sets that colour; on the one set it takes the colour off. */
function setColour(value: string | undefined): void {
  props.boxes.change(props.index, { colour: box.value?.colour === value ? undefined : value });
  focusWords();
}

/** Enter closes the card (a new line is Shift+Enter's); Esc closes it and the viewer's own Esc has nothing left to do. */
function onKey(event: KeyboardEvent): void {
  const key = shortcutPressed(event, 'mask');
  if (key === 'mask.done' || key === 'mask.leave') {
    event.preventDefault();
    event.stopPropagation();
    props.boxes.close();
  }
}

/** A press outside the card closes it (the layer's own press on a box opens the card again, if it was one). */
function onOutside(event: PointerEvent): void {
  if (event.target instanceof Node && root.value?.contains(event.target) !== true) {
    props.boxes.close();
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onOutside, true);
  focusWords();
});
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutside, true);
});
</script>

<template>
  <section
    v-if="box !== undefined"
    ref="root"
    class="c-preview-box-card"
    :class="{ 'c-preview-box-card_sheet': sheet }"
    :aria-label="t().boxNumber(number)"
    data-testid="box-card"
    @pointerdown.stop
    @wheel.stop
    @keydown="onKey"
  >
    <div class="c-preview-box-card__top">
      <span class="c-preview-box-card__number">{{ number }}</span>
      <c-segmented
        :model-value="box.kind"
        :label="t().boxKind"
        :options="KINDS"
        data-testid="box-kind"
        @pick="setKind"
      />
      <span class="c-preview-box-card__spacer" />
      <c-icon-button
        icon="trash"
        :label="t().boxDelete"
        data-testid="box-delete"
        @click="boxes.remove(index)"
      />
    </div>
    <c-field
      :model-value="box.words"
      :placeholder="box.kind === 'text' ? t().boxTextWords : t().boxObjectWords"
      multiline
      :rows="2"
      :maxlength="LAYOUT_BOX_WORDS_MAX"
      :clearable="false"
      data-testid="box-words"
      @update:model-value="(words: string) => boxes.change(index, { words })"
    />
    <div class="c-preview-box-card__foot">
      <span class="c-preview-box-card__hint"
        ><c-kbd :keys="shortcutKeys('mask.done')" />{{ t().boxDone }}</span
      >
      <span class="c-preview-box-card__colours" role="group" :aria-label="t().boxColour">
        <button
          v-for="colour in COLOURS"
          :key="colour.value"
          type="button"
          class="c-preview-box-card__swatch"
          :class="{ 'c-preview-box-card__swatch_set': box.colour === colour.value }"
          :style="{ '--swatch': colour.value }"
          :aria-label="colour.name"
          :aria-pressed="box.colour === colour.value"
          data-testid="box-colour"
          @click="setColour(colour.value)"
        />
      </span>
    </div>
  </section>
</template>

<style lang="sass" scoped>
// the card is a raised surface on the PC and the foot sheet on the phone (the layer wraps it), a block of its own on the page's insets
.c-preview-box-card
  +menu-surface
  +page-padding
  display: flex
  flex-direction: column
  gap: space(2)
  box-sizing: border-box
  width: size(box-card-w)
  max-width: 100%

// the phone's sheet: fixed to the screen's foot across its width, over the picture's bar
.c-preview-box-card_sheet
  position: fixed
  z-index: z(menu)
  +sheet
  max-width: 100%

.c-preview-box-card__top
  display: flex
  align-items: center
  gap: space(2)

// the number the box wears on the picture, so the card and the box read as one
.c-preview-box-card__number
  +text(label, 1)
  display: inline-flex
  flex: none
  align-items: center
  justify-content: center
  min-width: size(icon-lg)
  height: size(icon-lg)
  +squircle(sm)
  background: icon-ink(1)
  color: on-light()
  font-variant-numeric: tabular-nums

// the delete stands at the row's end: the spacer takes what the number and the toggle leave
.c-preview-box-card__spacer
  flex: 1

.c-preview-box-card__foot
  display: flex
  align-items: center
  justify-content: space-between
  gap: space(2)

.c-preview-box-card__hint
  +text(label, 3)
  display: inline-flex
  align-items: center
  gap: space(1)

.c-preview-box-card__colours
  display: flex
  gap: space(2)

// a colour is a dot of that colour; the one set wears the ink ring
.c-preview-box-card__swatch
  flex: none
  width: size(icon-sm)
  height: size(icon-sm)
  border-radius: 50%
  background: var(--swatch)
  box-shadow: 0 0 0 size(hairline) icon-ink(2)
  cursor: pointer

.c-preview-box-card__swatch_set
  box-shadow: 0 0 0 size(ring) icon-ink(1)
</style>
