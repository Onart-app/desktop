<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { COnartMark } from '../../shared/ui/index.ts';
import { START_SPLASH_FADE_MS, START_SPLASH_MAX_MS, endStartHandoff } from '../start-splash.ts';

/**
 * `<c-start-splash />` — the app's start: the Onart intro centred on the app's surface while the studio
 * loads, on the first load in a window only (`startSplashDue`; `c-app-root` mounts it). It stays until the intro has ended
 * AND the app is ready (`ready`: the first route mounted); while the app is not ready the
 * still wordmark holds. Then it fades out over 200 ms (its own curve, `splash-out`) and emits `done`, and the root removes
 * it. A cap of 10 s lets it leave anyway when `ready` never comes. Decorative (`aria-hidden`); the page under it is
 * `inert` until `done`.

 * `still`: the shell's own start page already played the intro in this window (`?intro=played`), so
 * the splash starts on the still wordmark, in the same place, and holds it until the app is ready; the fade, the cap and
 * the key swallowing are the same, and when it leaves it sets the session flag and takes the parameter out of the address.
 */
const props = withDefaults(
  defineProps<{
    /** Resolves when the first route is mounted (`firstRouteMounted`; it never rejects). */
    ready: Promise<void>;
    /** The intro has already played (on the shell's start page): no intro, the still wordmark from the first frame. */
    still?: boolean;
  }>(),
  { still: false },
);
const emit = defineEmits<{
  /** The fade is over: remove the splash. */
  done: [];
}>();

const introEnded = ref(props.still);
const appReady = ref(false);
const leaving = ref(false);
let fade: ReturnType<typeof setTimeout> | undefined;
let cap: ReturnType<typeof setTimeout> | undefined;

function leave(): void {
  if (leaving.value) {
    return;
  }
  leaving.value = true;
  if (props.still) {
    endStartHandoff();
  }
  clearTimeout(cap);
  fade = setTimeout(() => {
    emit('done');
  }, START_SPLASH_FADE_MS);
}

watch([introEnded, appReady], ([intro, app]) => {
  if (intro && app) {
    leave();
  }
});

onMounted(() => {
  // `ready` never rejects, but a rejection must not hold the splash
  void props.ready
    .catch(() => undefined)
    .then(() => {
      appReady.value = true;
    });
  cap = setTimeout(leave, START_SPLASH_MAX_MS);
});
/** The page is `inert` under the splash, but window-level keys (Ctrl+Enter) still run: none reaches the app until it is gone. */
function swallowKey(event: KeyboardEvent): void {
  event.stopImmediatePropagation();
}
onMounted(() => {
  window.addEventListener('keydown', swallowKey, true);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', swallowKey, true);
  clearTimeout(fade);
  clearTimeout(cap);
});
</script>

<template>
  <div
    class="c-start-splash"
    :class="{ 'c-start-splash_leaving': leaving }"
    data-testid="start-splash"
    aria-hidden="true"
  >
    <c-onart-mark size="splash" :intro="!still" @done="introEnded = true" />
  </div>
</template>

<style lang="sass" scoped>
.c-start-splash
  position: fixed
  inset: 0
  z-index: z(splash)
  display: flex
  align-items: center
  justify-content: center
  background: level(1)
  color: text-ink(1)
  transition: opacity dur(slow) ease(splash-out)

.c-start-splash_leaving
  opacity: 0
  pointer-events: none
</style>
