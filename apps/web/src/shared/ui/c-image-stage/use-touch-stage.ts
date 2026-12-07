import { CARRY_SLOP, isDoubleTap, isFinger } from '../../lib/index.ts';

import type { Tap } from '../../lib/index.ts';
import type { ZoomState } from './use-zoom.ts';

/** A second tap of a double tap must not also toggle through the `dblclick` it may fire, in ms. */
const TOGGLE_QUIET_MS = 500;

/** The pointer handlers a touch stage puts on its view; the form that owns the view adds what is its own (swipes, a long press). */
export interface TouchStage {
  /**
   * `pointerdown`: a finger or a pen goes to the pinch and the one-finger pan; a mouse starts the drag of a zoomed
   * picture (the middle button always). After the call `zoom.touch.pinching` tells whether two fingers are now zooming.
   */
  down: (event: PointerEvent) => void;
  /** `pointermove`. */
  move: (event: PointerEvent) => void;
  /**
   * `pointerup`: the finger leaves the pinch or the pan, and a tap that follows a tap closely toggles the zoom at the
   * tapped point (fit goes in, any other level goes back to fit). `wasTap` tells whether the press was a tap, read
   * after the zoom has let go of the finger; without it a tap is a single finger that never moved `CARRY_SLOP`.
   */
  up: (event: PointerEvent, wasTap?: () => boolean) => void;
  /** `pointercancel`: the finger leaves the zoom and no tap is remembered. */
  cancel: (event: PointerEvent) => void;
  /** `dblclick`: a mouse in a narrow window zooms, unless the touch path just did. */
  dblclick: (event: MouseEvent) => void;
}

/**
 * The touch gestures of a phone-form stage (on the gallery's phone preview, on the model card's
 * viewer): the zoom state's pinch and one-finger pan (`zoom.touch`), the mouse drag of a narrow window, the double tap
 * and the double click, over the `useZoom` of the view they are put on. No swipe and no long press: the gallery's phone
 * form adds those around these handlers, the light viewer has none. The handlers belong to one view; the zoom's own
 * `locked` flag (`useZoom`) is what keeps them still while the picture's real size is unknown. `toggling` hears a double
 * tap or a double click just before it toggles the zoom.
 */
export function useTouchStage(zoom: ZoomState, toggling?: () => void): TouchStage {
  let lastTap: Tap | null = null;
  let toggledAt = Number.NEGATIVE_INFINITY;
  // the fingers down and whether the press so far is a tap (one finger that has not moved)
  const fingers = new Map<number, { x: number; y: number }>();
  let tapping = false;

  /** A double tap or a double click: fit goes in to the tapped point, any other level goes back to fit. */
  function toggle(event: MouseEvent): void {
    toggledAt = performance.now();
    toggling?.();
    zoom.onDoubleClick(event);
  }

  function onDown(event: PointerEvent): void {
    if (isFinger(event.pointerType)) {
      tapping = fingers.size === 0;
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    zoom.touch.down(event);
    if (zoom.touch.pinching.value) {
      // two fingers zoom: no tap
      lastTap = null;
      tapping = false;
    } else if (!isFinger(event.pointerType)) {
      // a mouse in a narrow window drags a zoomed picture (and the middle button always)
      zoom.onPointerDown(event);
    }
  }

  function onMove(event: PointerEvent): void {
    const origin = fingers.get(event.pointerId);
    if (
      origin !== undefined &&
      Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >= CARRY_SLOP
    ) {
      tapping = false;
    }
    zoom.touch.move(event);
  }

  function onUp(event: PointerEvent, wasTap?: () => boolean): void {
    fingers.delete(event.pointerId);
    zoom.touch.up(event);
    const tapped = wasTap?.() ?? (tapping && fingers.size === 0);
    tapping = false;
    if (!tapped) {
      lastTap = null;
      return;
    }
    const tap = { t: event.timeStamp, x: event.clientX, y: event.clientY };
    if (isDoubleTap(lastTap, tap)) {
      lastTap = null;
      toggle(event);
    } else {
      lastTap = tap;
    }
  }

  function onCancel(event: PointerEvent): void {
    fingers.delete(event.pointerId);
    tapping = false;
    lastTap = null;
    zoom.touch.up(event);
  }

  function onDblclick(event: MouseEvent): void {
    if (performance.now() - toggledAt > TOGGLE_QUIET_MS) {
      toggle(event);
    }
  }

  return { down: onDown, move: onMove, up: onUp, cancel: onCancel, dblclick: onDblclick };
}
