<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { useSvgRefs } from '../../lib/index.ts';
import { O_OUTER_PATH } from '../c-onart-mark/outer-path.ts';

/** The soft backdrop's numbers, as the stylesheet states them (`$backdrop` in variables.sass), read from the part's own custom properties. */
interface SoftTokens {
  /** The picture's channels' factor, before the shade. */
  readonly dim: number;
  /** The picture's blur, px. */
  readonly blur: number;
  /** The grain's opacity. */
  readonly grainAlpha: number;
  /** The grain's cell, device px. */
  readonly grainCell: number;
  /** How many times a second the grain shimmers. */
  readonly grainRate: number;
  /** How far the glow reaches round the mark, px. */
  readonly glowReach: number;
  /** The glow's strength. */
  readonly glowAlpha: number;
}

/** The part's box, px: the page and the mark's size (`--soft-mark`, set by the owner). */
interface SoftBox {
  readonly width: number;
  readonly height: number;
  readonly mark: number;
}

const props = defineProps<{
  /** Reduced motion: the grain stands still. */
  still?: boolean;
}>();

defineSlots<{
  /** Under the shade: the picture the backdrop softens. */
  picture?: () => unknown;
  /** Over the glow: the mark itself, crisp. */
  mark?: () => unknown;
}>();

/**
 * `<c-soft-backdrop />` — the soft backdrop of a picture under the Onart O: under the shade (`shade()`, the studio's one layer over a picture) the owner's
 * `picture` slot holds the picture, already dimmed and blurred by `softPicture` with the tokens the slot gives; over the shade lie a fine
 * film grain, blended into the picture (soft light) so it reads as its texture, and a soft light glow round the mark's outer edge
 * (screen blend, outside the mark alone), and the `mark` slot's crisp mark lies over both. The grain is one SVG noise drawn at the device
 * pixel ratio, once; it shimmers by jumping to another place of its field a few times a second (`grain-rate`), never while hidden, and
 * stands still under reduced motion. The part lies in the dark look in either theme (it is on a picture) and is decorative. Its numbers are
 * `$backdrop` of variables.sass.
 */
const { id, url } = useSvgRefs('c-soft-backdrop');

/** The O's own square, units of its path. */
const MARK_UNITS = 36;
/** The grain's field is this much larger than the page on every side, px: the room its shimmer jumps in. */
const BLEED = 32;
/** How much the grain's grey is stretched round its middle: one channel's noise is faint, and the mean of three fainter. */
const STRETCH = 3;
/** The glow's room round the mark, in glow reaches: a gaussian is past 3 sigma (1.2 reaches) by then. */
const GLOW_ROOM = 1.5;
/** A gaussian's sigma as a share of the glow's reach. */
const GLOW_SIGMA = 0.4;

const root = ref<HTMLElement | null>(null);
const box = ref<SoftBox>({ width: 0, height: 0, mark: 0 });
const tokens = ref<SoftTokens>({
  dim: 1,
  blur: 0,
  grainAlpha: 0,
  grainCell: 1,
  grainRate: 1,
  glowReach: 0,
  glowAlpha: 0,
});
const ratio = ref(1);
const shimmer = ref({ x: 0, y: 0 });

let observer: ResizeObserver | null = null;
let timer = 0;

const measure = (): void => {
  const element = root.value;
  if (element === null) {
    return;
  }
  const style = getComputedStyle(element);
  const read = (name: string): number => parseFloat(style.getPropertyValue(`--soft-${name}`)) || 0;
  const rect = element.getBoundingClientRect();
  ratio.value = window.devicePixelRatio || 1;
  box.value = { width: rect.width, height: rect.height, mark: read('mark') };
  tokens.value = {
    dim: read('dim'),
    blur: read('blur'),
    grainAlpha: read('grain-alpha'),
    grainCell: read('grain-cell') || 1,
    grainRate: read('grain-rate') || 1,
    glowReach: read('glow-reach'),
    glowAlpha: read('glow-alpha'),
  };
};

/** Another place of the grain's field: anywhere within the bleed, never the place it is at. */
const jump = (): void => {
  const pick = (): number => Math.round((Math.random() * 2 - 1) * BLEED);
  shimmer.value = { x: pick(), y: pick() };
};
const sync = (): void => {
  clearInterval(timer);
  timer = 0;
  if (!props.still && !document.hidden) {
    timer = window.setInterval(jump, 1000 / tokens.value.grainRate);
  }
};

onMounted(() => {
  measure();
  if (root.value !== null && typeof ResizeObserver === 'function') {
    observer = new ResizeObserver(measure);
    observer.observe(root.value);
  }
  sync();
  document.addEventListener('visibilitychange', sync);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  document.removeEventListener('visibilitychange', sync);
  clearInterval(timer);
});

/** The owner reads the part's measured box and numbers to make its picture soft with them. */
defineExpose({ box, tokens });

/** The grain: the noise's base frequency gives a cell of `grain-cell` device pixels whatever the screen's ratio. */
const grain = computed(() => ({
  width: box.value.width + 2 * BLEED,
  height: box.value.height + 2 * BLEED,
  frequency: ratio.value / tokens.value.grainCell,
  matrix: [
    ...[STRETCH / 3, STRETCH / 3, STRETCH / 3, 0, (1 - STRETCH) / 2],
    ...[STRETCH / 3, STRETCH / 3, STRETCH / 3, 0, (1 - STRETCH) / 2],
    ...[STRETCH / 3, STRETCH / 3, STRETCH / 3, 0, (1 - STRETCH) / 2],
    ...[0, 0, 0, 0, 1],
  ].join(' '),
  x: `${String(shimmer.value.x)}px`,
  y: `${String(shimmer.value.y)}px`,
}));

/** The glow: the mark's outline blurred, in a square of the mark and its room; the mask holds the glow off the mark's own place. */
const glow = computed(() => {
  const room = tokens.value.glowReach * GLOW_ROOM;
  const side = box.value.mark + 2 * room;
  const scale = box.value.mark / MARK_UNITS;
  return {
    side,
    box: `0 0 ${String(side)} ${String(side)}`,
    sigma: tokens.value.glowReach * GLOW_SIGMA,
    place: `translate(${String(room)} ${String(room)}) scale(${String(scale)})`,
  };
});
</script>

<template>
  <div ref="root" class="c-soft-backdrop">
    <slot name="picture" />
    <div class="c-soft-backdrop__shade" />
    <svg
      class="c-soft-backdrop__grain"
      :style="{ '--soft-grain-x': grain.x, '--soft-grain-y': grain.y }"
      :width="grain.width"
      :height="grain.height"
      aria-hidden="true"
      focusable="false"
      data-testid="soft-grain"
    >
      <filter
        :id="id('grain')"
        x="0"
        y="0"
        width="100%"
        height="100%"
        color-interpolation-filters="sRGB"
      >
        <feTurbulence
          type="fractalNoise"
          :baseFrequency="grain.frequency"
          numOctaves="3"
          seed="3"
          stitchTiles="stitch"
        />
        <feColorMatrix type="matrix" :values="grain.matrix" />
      </filter>
      <rect width="100%" height="100%" :filter="url('grain')" />
    </svg>
    <svg
      class="c-soft-backdrop__glow"
      :width="glow.side"
      :height="glow.side"
      :viewBox="glow.box"
      aria-hidden="true"
      focusable="false"
      data-testid="soft-glow"
    >
      <defs>
        <filter
          :id="id('blur')"
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          :width="glow.side"
          :height="glow.side"
        >
          <feGaussianBlur :stdDeviation="glow.sigma" />
        </filter>
        <mask
          :id="id('outside')"
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          :width="glow.side"
          :height="glow.side"
        >
          <rect :width="glow.side" :height="glow.side" fill="white" />
          <path :d="O_OUTER_PATH" :transform="glow.place" fill="black" />
        </mask>
      </defs>
      <g :mask="url('outside')">
        <!-- the blur is on the group, in the glow's own pixels: on the path it would be stretched by the path's scale -->
        <g :filter="url('blur')">
          <path class="c-soft-backdrop__light" :d="O_OUTER_PATH" :transform="glow.place" />
        </g>
      </g>
    </svg>
    <slot name="mark" />
  </div>
</template>

<style lang="sass" scoped>
// the part's box: it lies on a picture, so it keeps the dark look in either theme; its own group, so the blends below meet the picture alone
.c-soft-backdrop
  position: relative
  overflow: hidden
  isolation: isolate
  +dark-look
  background: surface(panel)
  --soft-dim: #{backdrop(dim)}
  --soft-blur: #{backdrop(blur)}
  --soft-grain-alpha: #{backdrop(grain-alpha)}
  --soft-grain-cell: #{backdrop(grain-cell)}
  --soft-grain-rate: #{backdrop(grain-rate)}
  --soft-glow-reach: #{backdrop(glow-reach)}
  --soft-glow-alpha: #{backdrop(glow-alpha)}

.c-soft-backdrop__shade
  position: absolute
  inset: 0
  background: shade()

// the grain's field: rasterised once and only moved after (a layer of its own), a few times a second
.c-soft-backdrop__grain
  position: absolute
  top: 50%
  left: 50%
  transform: translate(calc(-50% + var(--soft-grain-x, 0px)), calc(-50% + var(--soft-grain-y, 0px)))
  will-change: transform
  mix-blend-mode: soft-light
  opacity: var(--soft-grain-alpha)
  pointer-events: none

// the glow lies centred on the page, as the mark does
.c-soft-backdrop__glow
  position: absolute
  top: 50%
  left: 50%
  transform: translate(-50%, -50%)
  mix-blend-mode: screen
  opacity: var(--soft-glow-alpha)
  pointer-events: none

.c-soft-backdrop__light
  fill: text-ink(1)
</style>
