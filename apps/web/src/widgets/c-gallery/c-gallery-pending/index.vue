<script setup lang="ts">
import { w } from '../../../shared/i18n/index.ts';
import { computed, onBeforeUnmount, ref } from 'vue';

import { jobCard } from '../../../entities/frame/index.ts';
import { useMenuAsk } from '../../../shared/lib/index.ts';
import { CIconButton, CTooltip } from '../../../shared/ui/index.ts';
import { useTileFacts } from '../tile-facts.ts';
import { useTileHover } from '../tile-hover.ts';
import CGalleryTileCard from '../c-gallery-tile-card/index.vue';
import CGalleryWork from '../c-gallery-work/index.vue';

import type { PendingEntry } from '../sections.ts';
import type { EngineState } from '@onart/contracts';

/** The gallery's words, read while drawing. */
const t = () => w().web.widgets.cGallery;

/**
 * `<c-gallery-pending :entry :paused :touch :engine-state :failure />` — the tile of a request that waits or runs, one stack
 * for all its frames. What it says (the state word, «ще N у черзі», the chip «2 / 4 · 62 %», the live preview, the ×) is the
 * work layer `c-gallery-work`, which a card's tile draws too; this is its host: the box, the hint and the menu. It is not a frame
 * (nothing to select or drag); the frame that is done becomes a tile beside it, and the last one takes its place. The tile of a
 * request's own card (`entry.cardId`) opens in the viewer on a double click, on touch a tap (`open`); no other pending tile opens. On hover
 * it says the request's parameters on the finished tile's card (`jobCard`, Shift: the whole prompt); on a touch screen
 * a «⋯» in the glass chip at its bottom left (a frame tile's) opens the menu, and a long press shows that card over the tile until the finger has lifted. The
 * context menu asks for «Зняти кадр» / «Зняти запит» (`cancel`, `menu`, whose third argument says a finger or pen asked, by right click
 * or by a long press, so the menu lights no row); the pointer over the tile
 * is told up (`hover`) so the parent's Del and Shift+Del reach it. The parent places it and sizes it to the
 * frame it will make.
 */
const props = defineProps<{
  entry: PendingEntry;
  /** The studio's queue is paused: a tile that waits says «пауза» (the one that ran is back among them: a pause stops it). */
  paused: boolean;
  /** The screen has no hover: the × is always drawn. */
  touch: boolean;
  /** The engine's state: loading a model or a failure speaks for the job at the head (the row reads it once). */
  engineState?: EngineState | undefined;
  /**
   * The memory window's word for a part this job waits for whose load failed («не завантажилось»): the tile says it instead of
   * «модель не в памʼяті», one state one word. Absent while none of them failed.
   */
  failure?: string | null | undefined;
}>();

const emit = defineEmits<{
  /** The × was pressed: cancel this one job. */
  cancel: [entry: PendingEntry];
  /** The skip button on the tile's chip was pressed: finish this job's frame from the steps done so far. */
  skip: [entry: PendingEntry];
  /** The context menu was asked for, at this point of the screen; `byTouch` when a finger or pen did it (no row takes focus). */
  menu: [entry: PendingEntry, point: { x: number; y: number }, byTouch: boolean];
  hover: [entry: PendingEntry, over: boolean];
  /** The tile is a card in the making (`entry.cardId`) and was double-clicked (tapped on touch): the viewer opens on it. */
  open: [entry: PendingEntry];
}>();

/** A press on the tile's own ground (not on its ×, skip or «⋯»): a card in the making opens in the viewer. */
function openCard(event: MouseEvent): void {
  const onButton = event.target instanceof Element && event.target.closest('button') !== null;
  if (props.entry.cardId !== undefined && !onButton) {
    emit('open', props.entry);
  }
}

const hit = ref<HTMLElement | null>(null);
const more = ref<HTMLElement | null>(null);
const facts = useTileFacts();
const { over, whole, setOver } = useTileHover((value) => {
  emit('hover', props.entry, value);
});

// the hint: the job's card (the finished tile's) from what core settled for it, the model alone while nothing is settled; none for a
// procedure's job (its model is the helper's, and the card of the frame it works on says the step)
const tip = computed(() => {
  const { settled, model, prompt, procedure } = props.entry;
  return procedure !== undefined
    ? null
    : jobCard(
        { model, prompt, settled },
        facts.models.value.find((item) => item.id === model),
        whole.value,
      );
});
const tipText = computed(() => tip.value?.text ?? '');
/** The «⋯» of a touch screen asks for the menu at the button. */
function openMenu(): void {
  const rect = more.value?.getBoundingClientRect();
  emit('menu', props.entry, { x: rect?.left ?? 0, y: rect?.bottom ?? 0 }, true);
}

// a right click asks for the menu (`useMenuAsk` of `shared/lib`); a finger resting on the tile does not: its way
// to the menu is the «⋯», and the rest only keeps the browser's own menu away
const { onContextMenu, press } = useMenuAsk(
  (point, byTouch) => {
    emit('menu', props.entry, point, byTouch);
  },
  0,
  () => undefined,
);

onBeforeUnmount(() => {
  if (over.value) {
    emit('hover', props.entry, false);
  }
});
</script>

<template>
  <div
    class="c-gallery-pending"
    :data-tile-key="entry.key"
    @contextmenu.prevent="onContextMenu"
    @click="touch && openCard($event)"
    @dblclick="!touch && openCard($event)"
    @mouseenter="setOver(true)"
    @mouseleave="setOver(false)"
    @pointerdown="press.start"
    @pointermove="press.move"
    @pointerup="press.end"
    @pointercancel="press.end"
  >
    <!-- the pointer's ground for the hint: under the work layer's ×, so it keeps its own hint -->
    <span ref="hit" class="c-gallery-pending__hit" aria-hidden="true">
      <c-tooltip :target="hit" :text="tipText" :card="tip !== null">
        <template v-if="tip !== null" #default><c-gallery-tile-card :card="tip" /></template>
      </c-tooltip>
    </span>
    <c-gallery-work
      :entry="entry"
      :paused="paused"
      :touch="touch"
      :over="over"
      :engine-state="engineState"
      :failure="failure"
      @cancel="(one) => emit('cancel', one)"
      @skip="(one) => emit('skip', one)"
    />
    <div v-if="touch" ref="more" class="c-gallery-pending__more" data-testid="pending-more">
      <c-icon-button icon="more" :label="t().note.more" tabindex="-1" @click="openMenu" />
    </div>
  </div>
</template>

<style lang="sass" scoped>
// the work layer fills it and draws everything the tile says; the tile keeps the size container the layer's rules read
.c-gallery-pending
  position: relative
  overflow: hidden
  container: tile / size
  +squircle(sm)

.c-gallery-pending__hit
  position: absolute
  inset: 0

// on a touch screen the frame tile's glass chip: bottom left at the same inset, one 32 px «⋯» in a 40 px chip
.c-gallery-pending__more
  position: absolute
  bottom: space(2)
  left: space(2)
  box-sizing: border-box
  display: flex
  align-items: center
  justify-content: center
  width: size(control-lg)
  height: size(control-lg)
  +float-bar
  +squircle(sm)

.c-gallery-pending__more :deep(.c-icon-button)
  flex: none
  width: size(control-sm)
  height: size(control-sm)
  border-radius: radius(xs)

.c-gallery-pending__more :deep(.c-icon-button)::after
  content: none
</style>
