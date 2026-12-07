import { onScopeDispose, ref } from 'vue';

/** A wheel gesture is over after this long without an event, in ms (the `base` duration token). */
const GESTURE_IDLE_MS = 150;
/** How long a key or double-click change animates, in ms (the `base` duration token). */
const ANIMATION_MS = 150;

/**
 * The two flags of the picture's layer: `moving` while a gesture runs (the wheel: until `GESTURE_IDLE_MS` without an
 * event; a drag: until `hold(false)`), and `animated` for the `ANIMATION_MS` after a key or a double-click.
 */
export function useLayerFlags() {
  const moving = ref(false);
  const animated = ref(false);
  let held = false;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let running: ReturnType<typeof setTimeout> | undefined;

  /** The wheel or a drag moved the picture: no animation lags behind the hand, and the layer is promoted. */
  function touch(): void {
    animated.value = false;
    moving.value = true;
    clearTimeout(idle);
    idle = setTimeout(() => {
      moving.value = held;
    }, GESTURE_IDLE_MS);
  }

  /** A drag holds the layer until it lets go. */
  function hold(on: boolean): void {
    held = on;
    if (on) {
      touch();
    } else {
      moving.value = false;
    }
  }

  /** A change from a key or a double-click animates for the `base` duration. */
  function animate(): void {
    animated.value = true;
    clearTimeout(running);
    running = setTimeout(() => {
      animated.value = false;
    }, ANIMATION_MS);
  }

  onScopeDispose(() => {
    clearTimeout(idle);
    clearTimeout(running);
  });
  return { moving, animated, touch, hold, animate };
}
