import { onScopeDispose } from 'vue';

/** How long a finger rests before it counts as a long press, in ms. */
export const LONG_PRESS_MS = 450;
/** How far a finger may drift during a long press, in px. */
export const LONG_PRESS_SLOP = 8;

/** A point of the screen, in client px. */
export interface PressPoint {
  x: number;
  y: number;
  /** The vertical band a menu opened here keeps clear of (the floating bar the point is a button of); none: the point itself. */
  clear?: { top: number; bottom: number } | undefined;
}

/** Whether a pointer type is a finger or a pen (a mouse and the keyboard have a right click and keys instead). */
export function isFinger(pointerType: string | undefined): boolean {
  return pointerType === 'touch' || pointerType === 'pen';
}

/** How long after the finger lifts a `click` still counts as the long press's own release, in ms. */
export const RELEASE_GRACE_MS = 400;

/** What the release of a long press may do: nothing (see `createReleaseGuard`). */
export interface ReleaseGuard {
  /** A long press fired: its release is to be swallowed. */
  arm: () => void;
  /** The finger lifted (or the press was cancelled) at `now`. */
  release: (now: number) => void;
  /** A new press began: whatever was armed is forgotten. */
  press: () => void;
  /** A `click` arrives at `now`: whether it is the armed long press's release (it is then taken, once). */
  take: (now: number) => boolean;
}

/**
 * The release of a long press that opened a sheet or a menu must not press what lies under the finger: the guard is armed
 * when the press fires, and the first `click` until `graceMs` after the finger lifts is the press's own. A `press` (a new
 * pointerdown) or a click after the grace forgets it, so a later tap is never lost. Pure: the clock is the caller's.
 */
export function createReleaseGuard(graceMs: number = RELEASE_GRACE_MS): ReleaseGuard {
  let armed = false;
  let releasedAt: number | undefined;
  const forget = (): void => {
    armed = false;
    releasedAt = undefined;
  };
  return {
    arm: () => {
      armed = true;
      releasedAt = undefined;
    },
    release: (now) => {
      if (armed) {
        releasedAt = now;
      }
    },
    press: forget,
    take: (now) => {
      const own = armed && (releasedAt === undefined || now - releasedAt <= graceMs);
      forget();
      return own;
    },
  };
}

const releaseGuard = createReleaseGuard();
let guardInstalled = false;

/**
 * Arms the window's one release guard (every long press that opens a menu goes through `useLongPress`, which calls this): the
 * listeners are put on the window once, in the capture phase, so the swallowed `click` never reaches the sheet's rows.
 */
function armReleaseGuard(): void {
  releaseGuard.arm();
  if (guardInstalled) {
    return;
  }
  guardInstalled = true;
  window.addEventListener('pointerdown', releaseGuard.press, true);
  const lifted = (event: Event): void => {
    releaseGuard.release(event.timeStamp);
  };
  window.addEventListener('pointerup', lifted, true);
  window.addEventListener('pointercancel', lifted, true);
  window.addEventListener(
    'click',
    (event) => {
      // a keyboard's click (detail 0) is never a finger's release
      if ((event as MouseEvent).detail > 0 && releaseGuard.take(event.timeStamp)) {
        event.stopPropagation();
        event.preventDefault();
      }
    },
    true,
  );
}

/** What `useLongPress` gives a component: call these from its pointer handlers. */
export interface LongPress {
  /** `pointerdown`: starts the timer for a finger or a pen (a mouse never long-presses: it has a right click). */
  start: (event: PointerEvent) => void;
  /** `pointermove`: a drift beyond the slop ends the wait. */
  move: (event: PointerEvent) => void;
  /** `pointerup` and `pointercancel`: ends the wait. */
  end: () => void;
  /**
   * Whether a long press fired since the last call (and forgets it): the `click` that follows the
   * lifted finger is then the press's own and must be ignored.
   */
  consume: () => boolean;
}

/**
 * The long press of a finger, for a tile and for the preview's picture: `onPress` is called with
 * the point where the finger rests after `delay` ms (450) unless it lifts or drifts more than
 * `slop` px (8) first. Mouse events never count. The timer stops when the calling scope is disposed. A fired press arms the
 * window's release guard (`createReleaseGuard`): the `click` of the lifted finger never reaches what the press opened.
 */
export function useLongPress(
  onPress: (point: PressPoint) => void,
  options: { delay?: number; slop?: number } = {},
): LongPress {
  const delay = options.delay ?? LONG_PRESS_MS;
  const slop = options.slop ?? LONG_PRESS_SLOP;
  let timer = 0;
  let from: PressPoint = { x: 0, y: 0 };
  let fired = false;

  const end = (): void => {
    clearTimeout(timer);
    timer = 0;
  };

  const start = (event: PointerEvent): void => {
    fired = false;
    if (!isFinger(event.pointerType)) {
      return;
    }
    from = { x: event.clientX, y: event.clientY };
    end();
    timer = window.setTimeout(() => {
      timer = 0;
      fired = true;
      armReleaseGuard();
      onPress(from);
    }, delay);
  };

  const move = (event: PointerEvent): void => {
    if (timer !== 0 && Math.hypot(event.clientX - from.x, event.clientY - from.y) > slop) {
      end();
    }
  };

  const consume = (): boolean => {
    const was = fired;
    fired = false;
    return was;
  };

  onScopeDispose(end);
  return { start, move, end, consume };
}
