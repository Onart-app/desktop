<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { arrowOf, isEnd, isHome } from '../../lib/index.ts';
import CTooltip from '../c-tooltip/index.vue';
import CIcon from '../icons/c-icon/index.vue';
import { pressedIcon } from '../icons/registry.ts';
import {
  HOVER_INTENT_MS,
  LAYER_SETTLE_MS,
  layerBox,
  leadingEdge,
  runsOf,
  splitRuns,
} from './layer.ts';

import type { IconName, RatioIconName } from '../icons/registry.ts';
import type { ItemBox, LayerBox } from './layer.ts';
import type { ComponentPublicInstance } from 'vue';
import type { Keycaps } from '../../lib/index.ts';

/** One choice of a segmented control: an icon, a label, or both (an icon-only choice needs `title`). */
interface SegmentedOption {
  value: string;
  label?: string | undefined;
  icon?: IconName | RatioIconName;
  /** The accessible name and tooltip of an icon-only choice. */
  title?: string;
  /** A tooltip for a labelled choice (why it is `disabled`): `c-tooltip` with this text. */
  hint?: string | undefined;
  /** The shortcut, shown as keycaps in a tooltip; a labelled choice then gets one too (its label is the text). */
  kbd?: Keycaps | undefined;
  /** A count after the icon (a chip that tells how many it holds): short, such as `12` or `500+`; the accessible name stays `title`. */
  count?: string | undefined;
  /** Not possible now but may be later in the same view: dimmed, refuses a press (`aria-disabled`, still focusable). */
  disabled?: boolean | undefined;
  /** A colour (a CSS value) for a small round dot before the label: what the choice is drawn with elsewhere (an area kind's brush). */
  dot?: string | undefined;
  /** A thin vertical divider before this choice, parting two groups of a `row` (ignored on the first choice and in `tiles`). */
  divider?: boolean | undefined;
}

/**
 * `<c-segmented v-model="format" :options="ratios" layout="tiles" />` — a segmented choice,
 * toggle or tabs: one common fill a level above the panel (a raised well),
 * no border, 2 px padding and gap; the active item is the next level above the well. `row` lays the items
 * in a line (the gallery filter, the phone tabs: `fill` makes the items 48 px, the well 52); `tiles` makes equal columns with the icon over
 * the label (the aspect ratios, widest to tallest). The items are one Tab stop (the lit one, or the one last focused): ← → Home End move between them, Tab leaves. Items are buttons with
 * `aria-pressed`. `pick` fires on every press, also on the chosen item (a control that must react to a
 * press of the lit item listens to it instead of the model), but never on a `disabled` one. `range` lights several items together (the gallery's vote and author filters): every item of it is
 * pressed and the model is not what is lit. Adjacent lit items share one background, a floating layer under the items: its left
 * and right edges move separately, the leading one first with a soft overshoot, so it stretches and settles. Two runs that are not
 * adjacent get one each: the layer stays at its run and an identical one starts at its box and slides to the other run; when the
 * runs become one, that one slides back and goes. While an item is hovered the background moves, in a lighter tone, to the items
 * `preview` gives for that item (a press fixes it). An option's `count` stands after its icon; its `dot` before its icon or label; its `divider`
 * draws a thin line between it and the choice before it.
 */
const props = withDefaults(
  defineProps<{
    options: readonly SegmentedOption[];
    /** The group's accessible name. */
    label?: string | undefined;
    layout?: 'row' | 'tiles';
    /** Spreads a `row` over the parent's width, its items sharing it equally (the phone tabs). */
    fill?: boolean;
    /**
     * A `row` whose labels read whole (named options that can meet a narrow row): the items share the well's width equally, none wider than its
     * label on one line (with `fill` the cap is dropped, the items fill the line) and none narrower than its longest word; an item with
     * too little room takes its label on two lines, centred, and the well grows by them.
     */
    wrap?: boolean;
    /** The values of the items lit together, adjacent or not; values that are not found are ignored, and none found lights the model. */
    range?: readonly string[] | undefined;
    /** The values a press on `value` would light now, for the hover preview; by default that value alone. */
    preview?: (value: string) => readonly string[];
  }>(),
  {
    label: undefined,
    layout: 'row',
    fill: false,
    wrap: false,
    range: undefined,
    preview: (value: string): readonly string[] => [value],
  },
);

/** The chosen option's value. */
const model = defineModel<string>({ required: true });

const emit = defineEmits<{
  /** An item was pressed, also the one already chosen (`update:modelValue` fires only on a change). */
  pick: [value: string];
}>();

function pick(value: string, disabled: boolean | undefined): void {
  if (disabled === true) {
    return;
  }
  model.value = value;
  emit('pick', value);
  // the press fixed what the hover showed: the layer rests on the lit run (solid) until the pointer enters an item again
  onLeave();
}

/** The indexes of the items whose value is in `values`. */
function indexesOf(values: readonly string[]): number[] {
  return props.options.flatMap((option, i) => (values.includes(option.value) ? [i] : []));
}

/** The items lit: the `range` found, else the chosen one. */
const litIndexes = computed<readonly number[]>(() => {
  const found = indexesOf(props.range ?? []);
  return found.length > 0 ? found : indexesOf([model.value]);
});

function lit(index: number): boolean {
  return litIndexes.value.includes(index);
}

/** The lit items as runs of adjacent ones. */
const litRuns = computed(() => runsOf(litIndexes.value));

/** The item under a mouse or pen, by index (touch has no hover). */
const hovered = ref<number | null>(null);

let intent: ReturnType<typeof setTimeout> | undefined;

function clearIntent(): void {
  clearTimeout(intent);
  intent = undefined;
}

/**
 * The pointer entered an item: the preview starts only once it rests there for `HOVER_INTENT_MS` (crossing a toolbar
 * sweeps over items with no intent to press); once a preview is on, moving to another item switches at once.
 */
function onEnter(event: PointerEvent, index: number, disabled: boolean | undefined): void {
  clearIntent();
  if (event.pointerType === 'touch' || disabled === true) {
    hovered.value = null;
  } else if (hovered.value !== null) {
    hovered.value = index;
  } else {
    intent = setTimeout(() => {
      hovered.value = index;
    }, HOVER_INTENT_MS);
  }
}

/** The pointer left the control: no preview, and none pending. */
function onLeave(): void {
  clearIntent();
  hovered.value = null;
}

/** The runs on show: the ones a press on the hovered item would light, else the lit runs. */
const shownRuns = computed(() => {
  const option = hovered.value === null ? undefined : props.options[hovered.value];
  const runs = option === undefined ? [] : runsOf(indexesOf(props.preview(option.value)));
  return runs.length > 0 ? runs : litRuns.value;
});

/** The item the layer rests at (its run's first): the run it stays at when the lit items divide in two. */
const anchor = ref(0);
const shown = computed(() => splitRuns(shownRuns.value, anchor.value));
/** The run the layer shows. */
const shownRun = computed(() => shown.value.main);
watch(shownRun, (run) => {
  anchor.value = run?.[0] ?? anchor.value;
});

/** The layer shows runs that are not the lit ones yet: drawn in the lighter tone. */
const previewing = computed(
  () => JSON.stringify(shownRuns.value) !== JSON.stringify(litRuns.value),
);

const items = ref<(HTMLElement | null)[]>([]);

/** The item that last had focus: the control's one tab stop, until the model changes and the lit item takes it back. */
const focused = ref<number | null>(null);
watch(model, () => {
  focused.value = null;
});
const stop = computed(() => focused.value ?? Math.max(0, litRuns.value[0]?.[0] ?? 0));

/** Left and right move focus along the items (Home and End to the ends), stopping at the ends; a press then picks. */
function onKeydown(event: KeyboardEvent, index: number): void {
  const arrow = arrowOf(event);
  const last = props.options.length - 1;
  const target = isHome(event)
    ? 0
    : isEnd(event)
      ? last
      : arrow === 'left'
        ? Math.max(0, index - 1)
        : arrow === 'right'
          ? Math.min(last, index + 1)
          : null;
  if (target === null) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  items.value[target]?.focus({ preventScroll: true });
}

function setItem(index: number, el: Element | ComponentPublicInstance | null): void {
  items.value[index] = el instanceof HTMLElement ? el : null;
}

const root = ref<HTMLElement | null>(null);
/** The items' boxes and the control's width as measured; kept right on a resize. */
const measured = ref<{ boxes: (ItemBox | null)[]; width: number } | null>(null);

function measure(): void {
  if (root.value === null) {
    return;
  }
  // fractional rects, not the rounded offsets: the layer's edge meets the item's edge exactly (the well has no border)
  const rect = root.value.getBoundingClientRect();
  measured.value = {
    width: rect.width,
    boxes: props.options.map((_, i) => {
      const el = items.value[i];
      if (el === null || el === undefined) {
        return null;
      }
      const at = el.getBoundingClientRect();
      return { left: at.left - rect.left, width: at.width };
    }),
  };
}

/** The layer's box for the run on show; the leading edge of its last move is kept for the style. */
const box = computed<LayerBox | null>(() =>
  measured.value === null || shownRun.value === null
    ? null
    : layerBox(measured.value.boxes, shownRun.value, measured.value.width),
);
const lead = ref<'left' | 'right'>('right');
/** Moves are animated only after the first box is drawn: the layer never flies in from nowhere. */
const settled = ref(false);

watch(box, (next, prev) => {
  if (next !== null) {
    lead.value = leadingEdge(prev, next);
    if (prev !== null) {
      settled.value = true;
    }
  }
});

/** The second layer of a pair of runs that are not adjacent: its box. */
const partner = ref<LayerBox | null>(null);
/** The box of the other run, when there is one. */
const partnerBox = computed<LayerBox | null>(() =>
  measured.value === null || shown.value.other === null
    ? null
    : layerBox(measured.value.boxes, shown.value.other, measured.value.width),
);
let reap: ReturnType<typeof setTimeout> | undefined;

/**
 * The second layer follows the other run: it starts at the layer's box and, once drawn there (a layout read makes the start a
 * style it can leave), slides to its run; when the other run is gone it slides to the layer and is taken away.
 */
watch([box, partnerBox], ([main, other], [before]) => {
  clearTimeout(reap);
  if (main === null) {
    partner.value = null;
  } else if (other === null) {
    if (partner.value !== null) {
      partner.value = { ...main };
      reap = setTimeout(() => {
        partner.value = null;
      }, LAYER_SETTLE_MS);
    }
  } else if (partner.value === null && before !== null) {
    partner.value = { ...main };
    void nextTick(() => {
      void root.value?.offsetWidth;
      partner.value = { ...other };
    });
  } else {
    // the first draw, or a layer already out: in place, nothing flies in from nowhere
    partner.value = { ...other };
  }
});

let observer: ResizeObserver | undefined;
onMounted(() => {
  measure();
  if (typeof ResizeObserver !== 'undefined' && root.value !== null) {
    observer = new ResizeObserver(measure);
    observer.observe(root.value);
    for (const el of items.value) {
      if (el !== null) {
        observer.observe(el);
      }
    }
  }
});
onBeforeUnmount(() => {
  clearIntent();
  clearTimeout(reap);
  observer?.disconnect();
});
// a changed set of items is measured once it is drawn (and observed again)
watch(
  () => props.options.map((option) => option.value).join('\n'),
  () => {
    void nextTick(() => {
      measure();
      for (const el of items.value) {
        if (el !== null) {
          observer?.observe(el);
        }
      }
    });
  },
);
</script>

<template>
  <div
    ref="root"
    class="c-segmented"
    :class="[
      `c-segmented_${layout}`,
      {
        'c-segmented_fill': fill,
        'c-segmented_wrap': wrap && layout === 'row',
        'c-segmented_wrap-fill': wrap && fill && layout === 'row',
      },
    ]"
    role="group"
    :aria-label="label"
    @pointerleave="onLeave"
  >
    <!-- the lit background: one layer under the items; the tiles have none (they are lit by tone alone) -->
    <span v-if="layout !== 'tiles' && box !== null" class="c-segmented__clip" aria-hidden="true">
      <span
        class="c-segmented__layer"
        :class="{
          'c-segmented__layer_preview': previewing,
          'c-segmented__layer_settled': settled,
          [`c-segmented__layer_lead-${lead}`]: true,
        }"
        :style="{ '--layer-left': `${box.left}px`, '--layer-right': `${box.right}px` }"
      />
      <span
        v-if="partner !== null"
        class="c-segmented__layer c-segmented__layer_slide"
        :class="{ 'c-segmented__layer_preview': previewing }"
        :style="{ '--layer-left': `${partner.left}px`, '--layer-right': `${partner.right}px` }"
      />
    </span>
    <template v-for="(option, i) in options" :key="option.value">
      <span
        v-if="option.divider === true && i > 0 && layout === 'row'"
        class="c-segmented__divider"
        aria-hidden="true"
      />
      <button
        :ref="(el) => setItem(i, el)"
        class="c-segmented__item"
        :class="{ 'c-segmented__item_tile': layout === 'tiles' }"
        type="button"
        :aria-pressed="lit(i)"
        :aria-label="option.label ? undefined : option.title"
        :aria-disabled="option.disabled === true ? 'true' : undefined"
        :tabindex="i === stop ? 0 : -1"
        @focus="focused = i"
        @keydown="onKeydown($event, i)"
        @click="pick(option.value, option.disabled)"
        @pointerenter="onEnter($event, i, option.disabled)"
      >
        <span
          v-if="option.dot"
          class="c-segmented__dot"
          aria-hidden="true"
          :style="{ '--dot': option.dot }"
        />
        <c-icon v-if="option.icon" :name="lit(i) ? pressedIcon(option.icon) : option.icon" />
        <span v-if="option.label" class="c-segmented__label">{{ option.label }}</span>
        <span v-if="option.count !== undefined" class="c-segmented__count">{{ option.count }}</span>
        <c-tooltip
          v-if="option.kbd || option.hint || (!option.label && option.title)"
          :target="items[i] ?? null"
          :text="option.hint ?? option.title ?? option.label ?? ''"
          :kbd="option.kbd"
        />
      </button>
    </template>
  </div>
</template>

<style lang="sass" scoped>
.c-segmented
  position: relative
  +well

// equal columns that fill the parent: the aspect ratios. No well and no padding: the active
// ratio is lit by tone alone, white, and the others are dimmed
.c-segmented_tiles
  display: grid
  grid-auto-columns: minmax(0, 1fr)
  grid-auto-flow: column
  gap: 0
  width: 100%
  padding: 0
  background: none

// a row that fills its parent: the items share the width equally
.c-segmented_fill
  display: flex
  width: 100%

.c-segmented_fill .c-segmented__item
  flex: 1
  // the phone tabs: a thumb-sized target
  height: size(touch-target)

// a row whose labels read whole: the items share the width equally, capped at their one line and floored at their longest word; an item
// with too little room takes two lines. The runner reads the items' boxes, so it follows the taller well
.c-segmented_wrap .c-segmented__item
  flex: 1 1 0
  min-width: min-content
  max-width: max-content
  height: auto
  min-height: $well-item-h
  padding-block: space(1)

// `fill` + `wrap`: the items fill the line, as tall as a finger needs
.c-segmented_wrap-fill .c-segmented__item
  max-width: none
  min-height: size(touch-target)

.c-segmented_wrap .c-segmented__label
  white-space: normal
  text-align: center
  overflow-wrap: normal

// an item sits above the layer, and has no lit background of its own: the layer is the lit background; the
// hover is the layer moving to the item, so the item itself takes no tint
.c-segmented__item
  +well-item
  // a well held to a narrower width (`max-width`) shortens its words, it never lets one hang out of the well
  min-width: 0
  position: relative
  // on the phone the item takes the touches above and below it up to a finger's height, from the height its row gives it
  +touch-layer($well-item-h, y)
  +still
  // the light is the press's: a hovered item that is not lit keeps its resting tone, only the layer moves to it
  +can-hover
    &:hover:not([aria-pressed='true'])
      +tone(2)

// the items that are a finger's size already need no layer
.c-segmented_fill .c-segmented__item::after,
.c-segmented__item_tile::after
  content: none

// the well's clip: the jelly overshoot never leaves the well (a tooltip floats outside it)
.c-segmented__clip
  position: absolute
  inset: 0
  overflow: clip
  border-radius: radius(sm)
  pointer-events: none

// the lit background: one layer under the items, its edges two insets that move on their own: the leading edge
// goes first with a soft overshoot, the trailing one a beat later, so it stretches and settles. The first box is
// drawn in place; reduced motion draws the end state
.c-segmented__layer
  position: absolute
  top: space(.5)
  bottom: space(.5)
  left: var(--layer-left)
  right: var(--layer-right)
  border-radius: radius(xs)
  background: var(--runner)
  pointer-events: none

.c-segmented__layer_settled
  transition-property: left, right, background-color
  transition-duration: dur(jelly-trail), dur(jelly-trail), dur(base)
  transition-timing-function: ease(jelly-trail), ease(jelly-trail), ease()
  transition-delay: dur(jelly-lag), dur(jelly-lag), 0ms
  +reduced-motion
    transition: none

.c-segmented__layer_settled.c-segmented__layer_lead-left
  transition-duration: dur(jelly-lead), dur(jelly-trail), dur(base)
  transition-timing-function: ease(jelly-lead), ease(jelly-trail), ease()
  transition-delay: 0ms, dur(jelly-lag), 0ms
  +reduced-motion
    transition: none

.c-segmented__layer_settled.c-segmented__layer_lead-right
  transition-duration: dur(jelly-trail), dur(jelly-lead), dur(base)
  transition-timing-function: ease(jelly-trail), ease(jelly-lead), ease()
  transition-delay: dur(jelly-lag), 0ms, 0ms
  +reduced-motion
    transition: none

// the second layer of two runs that are not adjacent slides whole: both edges at once on the trailing curve, no lag, no overshoot
.c-segmented__layer_slide
  transition-property: left, right, background-color
  transition-duration: dur(jelly-trail), dur(jelly-trail), dur(base)
  transition-timing-function: ease(jelly-trail), ease(jelly-trail), ease()
  +reduced-motion
    transition: none

// what a press would light now, under the pointer: the runner lifted
.c-segmented__layer_preview
  background: var(--runner-hover)

// a choice that is not possible now: no hover tint, the tertiary tone, no pointer cursor
.c-segmented__item[aria-disabled='true']
  cursor: default
  +tone(3)
  +can-hover
    &:hover:not([aria-pressed='true'])
      background: none
      +tone(3)

// a tile stacks the proportion icon over the ratio, compact; it has no fill at rest, the chosen one is lit by tone. Under the pointer it takes the
// hover fill as well as the tone, so a hover is never mistaken for the choice
.c-segmented__item_tile
  flex-direction: column
  align-items: center
  justify-content: center
  gap: space(.5)
  height: size(control-xl)
  min-width: 0
  padding: 0
  font-variant-numeric: tabular-nums
  +tone(3)
  +hover-layer
  +can-hover
    &:hover
      +tone(2)
  &[aria-pressed='true']
    +tone(1)
  &[aria-disabled='true']
    +still

.c-segmented__label
  min-width: 0
  +truncate

// a thin vertical line between two groups of items, short of the well's height so it never touches its edges
.c-segmented__divider
  flex: none
  width: size(hairline)
  margin: space(2) space(.5)
  background: var(--line)

// the colour of the thing the choice stands for (an area kind's brush): a small round dot before the label
.c-segmented__dot
  flex: none
  width: space(2)
  height: space(2)
  border-radius: radius(round)
  background: var(--dot)

// the count of a chip: digits of one width, so a changed number does not shift the chips beside it
.c-segmented__count
  font-variant-numeric: tabular-nums
</style>
