import { ref } from 'vue';

import { CARRY_SLOP, isFinger, pairOf } from '../../lib/index.ts';
import { panBy, pinchTo } from './zoom.ts';

import type { Pair, Point, Scene, Zoom } from './zoom.ts';
import type { Ref } from 'vue';

/** What the touch gestures read of the zoom and do to it (`useZoom` fills it in). */
export interface TouchEnv {
  /** The picture's scene, or `undefined` while it cannot be placed (no gesture then). */
  scene: () => Scene | undefined;
  /** Where the picture is now. */
  zoom: () => Zoom;
  /** Moves the picture. */
  set: (zoom: Zoom) => void;
  /** The picture is zoomed in (not at fit): one finger pans it. */
  zoomed: () => boolean;
  /** A gesture holds the layer (`true` from its start until it lets go). */
  hold: (on: boolean) => void;
  /** The picture moved under the fingers. */
  moved: () => void;
  /** The pinch is over: the zoom settles (near fit it lands on fit). */
  settle: () => void;
  /** A client point in the view's own coordinates. */
  local: (event: PointerEvent) => Point;
}

/** The pointer handlers of the touch gestures. */
export interface TouchZoom {
  /** Two fingers are down on the picture: it follows their spread and midpoint. */
  pinching: Readonly<Ref<boolean>>;
  /** `pointerdown` of a finger or a pen (a mouse is `useZoom`'s own drag). */
  down: (event: PointerEvent) => void;
  /** `pointermove`. */
  move: (event: PointerEvent) => void;
  /** `pointerup` and `pointercancel`. */
  up: (event: PointerEvent) => void;
}

/** A one-finger pan: starts after `CARRY_SLOP`, or at once when it continues a pinch's remaining finger. */
interface Pan {
  readonly origin: Point;
  last: Point;
  active: boolean;
}

/** One finger drags a zoomed picture to `at`: past `CARRY_SLOP` of the press, or at once for a continued pan. */
function dragTo(pan: Pan, at: Point, scene: Scene, env: TouchEnv): void {
  pan.active ||= Math.hypot(at.x - pan.origin.x, at.y - pan.origin.y) >= CARRY_SLOP;
  if (pan.active) {
    const by = { x: at.x - pan.last.x, y: at.y - pan.last.y };
    env.set(panBy(env.zoom(), by, scene.image, scene.view));
    pan.last = at;
    env.moved();
  }
}

/**
 * The touch gestures of the phone's zoom, over the same `zoom.ts` math as the desktop: a pinch (`pinchTo`:
 * the scale follows the fingers' spread, the picture follows their midpoint; the first two fingers count, and when one
 * lifts the next pair takes over from where the picture is) and, while zoomed, a one-finger pan that starts past
 * `CARRY_SLOP`, so a tap never moves the picture. A pinch is over with its second finger; `settle` then lands a picture
 * close to fit on fit, and the finger that stays on the glass goes on panning without a jump.
 */
export function useTouchZoom(env: TouchEnv): TouchZoom {
  const pinching = ref(false);
  const fingers = new Map<number, Point>();
  let pinch: { start: Zoom; from: Pair } | undefined;
  let pan: Pan | undefined;

  /** Takes the picture as it is now as the pinch's start with the pair as it stands, or ends the pinch. */
  function rebase(): void {
    const from = pairOf(fingers);
    pan = undefined;
    if (from === undefined || env.scene() === undefined) {
      pinch = undefined;
      return;
    }
    if (pinch === undefined) {
      env.hold(true);
    }
    pinch = { start: env.zoom(), from };
    pinching.value = true;
  }

  function endPinch(): void {
    pinch = undefined;
    pinching.value = false;
    env.settle();
    env.hold(false);
    const [rest] = [...fingers.values()];
    pan = rest === undefined ? undefined : { origin: rest, last: rest, active: true };
  }

  function down(event: PointerEvent): void {
    if (!isFinger(event.pointerType)) {
      return;
    }
    const at = env.local(event);
    fingers.set(event.pointerId, at);
    if (fingers.size === 1) {
      pan = { origin: at, last: at, active: false };
    } else {
      rebase();
    }
  }

  function move(event: PointerEvent): void {
    const scene = env.scene();
    if (!fingers.has(event.pointerId) || scene === undefined) {
      return;
    }
    const at = env.local(event);
    fingers.set(event.pointerId, at);
    const now = pairOf(fingers);
    if (pinch !== undefined && now !== undefined) {
      env.set(pinchTo(pinch.start, pinch.from, now, scene));
      env.moved();
    } else if (fingers.size === 1 && pan !== undefined && env.zoomed()) {
      dragTo(pan, at, scene, env);
    }
  }

  function up(event: PointerEvent): void {
    if (!fingers.delete(event.pointerId)) {
      return;
    }
    if (pinch === undefined) {
      pan = undefined;
    } else if (fingers.size >= 2) {
      rebase();
    } else {
      endPinch();
    }
  }

  return { pinching, down, move, up };
}
