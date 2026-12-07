<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';

import {
  AGENT_CHEVRON,
  AGENT_CURSOR,
  AGENT_STROKE,
  agentTimeline,
  AGENT_WINDOW_MS,
} from './agent-glyph.ts';
import { ONART_INTRO } from './onart-intro.ts';
import { MASTER_VIEW_BOX, O_VIEW_BOX } from './master-paths.ts';

/**
 * `<c-onart-mark />` — the user's mark: the wordmark «Onart», or the O alone, drawn from the master's own path
 * data in `currentColor` (the parent sets the tone). Decorative (`aria-hidden`): the parent carries the name «Onart» as
 * text (the top bar's title does, visually hidden).

 * `intro` plays the opening animation once (the toggle that becomes the O, 2380 ms, `render(t)` of
 * `shared/lib/motion` driven by the frame clock) and emits `done` when the last frame, the master pixel for pixel, is
 * up. Reduced motion draws the still wordmark and emits `done` at once. `intro` is for the wordmark; the O alone is
 * drawn still. To play it again, remount it (`:key`). The first frame is empty, so nothing flashes before it starts.

 * `agentPulse` shows that an agent is giving commands: a white `>_` in the O's counter (the same drawing in the wordmark and the
 * O alone), invisible until the value changes. Each change starts the timeline again (`agentTimeline`: a flash to 1, down to 0.7,
 * held, then to nothing by 20 s), paint only, nothing moves. It joins the still mark; the intro never shows it.
 */
const props = withDefaults(
  defineProps<{
    /** The whole wordmark, or the O alone. */
    variant?: 'wordmark' | 'o';
    /** `bar`: 22 px high (the top bar's); `block`: 24 px high (a page's main block); `logo`: 48 px (the O in an engine row's logo place); `splash`: 216 px wide (the start). */
    size?: 'bar' | 'block' | 'logo' | 'splash';
    /** Play the opening animation once on mount. */
    intro?: boolean;
    /** A counter of agent commands: every change re-arms the `>_` in the O. Nothing shows at the first value. */
    agentPulse?: number;
  }>(),
  { variant: 'wordmark', size: 'bar', intro: false, agentPulse: 0 },
);
const emit = defineEmits<{
  /** The intro reached its last frame (or reduced motion drew the still one). */
  done: [];
}>();

const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const animated = props.intro && props.variant === 'wordmark' && !reduced;
// ms since the first frame of the intro; null once it is over (or when it never plays)
const time = ref<number | null>(animated ? 0 : null);
const maskId = `c-onart-mark-${useId()}`;

const scene = computed(() => ONART_INTRO.render(time.value ?? ONART_INTRO.end));
const viewBox = computed(() => (props.variant === 'o' ? O_VIEW_BOX : MASTER_VIEW_BOX));
// the last frame: the master's paths verbatim (the O alone for the O), the O even-odd
const finalPaths = computed(() =>
  (props.variant === 'o' ? ONART_INTRO.master.slice(-1) : ONART_INTRO.master).map((path) => ({
    d: path.d,
    rule: path.evenodd ? ('evenodd' as const) : undefined,
  })),
);
// the knob fading in is a hole of this mask over the body
const knobMask = computed(() => (scene.value.final ? null : scene.value.knobMask));
const body = computed(() => {
  const now = scene.value;
  return now.final
    ? null
    : {
        d: now.bodyD,
        opacity: now.bodyOpacity,
        mask: now.knobMask === null ? undefined : `url(#${maskId})`,
        text: now.textOpacity > 0 ? { opacity: now.textOpacity, dx: now.textDx } : null,
      };
});
// the first four paths of the master are «nart»
const letters = ONART_INTRO.master.slice(0, -1);

// the `>_` of the still mark; each pulse is one animation of it, replaced by the next
const glyph = ref<SVGGElement | null>(null);
let pulse: Animation | undefined;
/** Cancels the running pulse; its `finished` promise rejects on a cancel, which nobody waits for. */
function stopPulse(): void {
  pulse?.finished.catch(() => undefined);
  pulse?.cancel();
}
watch(
  () => props.agentPulse,
  () => {
    stopPulse();
    pulse = glyph.value?.animate?.(agentTimeline(reduced), { duration: AGENT_WINDOW_MS });
  },
);

let frame = 0;
let origin: number | undefined;
function tick(now: number): void {
  origin ??= now;
  const elapsed = now - origin;
  if (elapsed >= ONART_INTRO.end) {
    time.value = null;
    emit('done');
    return;
  }
  time.value = elapsed;
  frame = requestAnimationFrame(tick);
}
onMounted(() => {
  if (animated) {
    frame = requestAnimationFrame(tick);
  } else if (props.intro) {
    emit('done');
  }
});
onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  stopPulse();
});
</script>

<template>
  <svg
    class="c-onart-mark"
    :class="`c-onart-mark_${size}`"
    :viewBox="viewBox"
    aria-hidden="true"
    focusable="false"
  >
    <template v-if="body === null">
      <path
        v-for="path in finalPaths"
        :key="path.d"
        :d="path.d"
        :fill-rule="path.rule"
        :clip-rule="path.rule"
      />
      <g ref="glyph" class="c-onart-mark__agent" opacity="0" :stroke-width="AGENT_STROKE">
        <path :d="AGENT_CHEVRON" />
        <path :d="AGENT_CURSOR" />
      </g>
    </template>
    <template v-else>
      <mask
        v-if="knobMask"
        :id="maskId"
        maskUnits="userSpaceOnUse"
        x="-40"
        y="-40"
        width="220"
        height="120"
      >
        <rect x="-40" y="-40" width="220" height="120" fill="white" />
        <path :d="knobMask.d" fill="black" :fill-opacity="knobMask.opacity" />
      </mask>
      <path fill-rule="evenodd" :d="body.d" :opacity="body.opacity" :mask="body.mask" />
      <g v-if="body.text" :opacity="body.text.opacity" :transform="`translate(${body.text.dx} 0)`">
        <path v-for="letter in letters" :key="letter.d" :d="letter.d" />
      </g>
    </template>
  </svg>
</template>

<style lang="sass" scoped>
.c-onart-mark
  display: block
  fill: currentColor

// the `>_` is a stroke, not a fill; white, the accent
.c-onart-mark__agent
  fill: none
  stroke: accent()
  stroke-linecap: round
  stroke-linejoin: round

// the width follows from the viewBox's ratio
.c-onart-mark_bar
  height: exception(onart-mark)

.c-onart-mark_block
  height: exception(onart-mark-block)

.c-onart-mark_logo
  flex: none
  width: size(engine-logo)
  height: size(engine-logo)

.c-onart-mark_splash
  width: size(onart-splash)
</style>
