import { isEscape } from './control-keys.ts';

/** How far the pointer moves with the button held before a press becomes a drag, in px. */
export const CARRY_SLOP = 4;

// ---- the click after a drag: whatever the user let go over, it must not select or open anything ----

let swallowing = false;
let swallowWaitsForUp = false;

function onSwallowedClick(event: MouseEvent): void {
  // a click with no press behind it (Enter or Space on a button, a script's `click()`: `detail` 0) is not the release's
  if (event.detail === 0) {
    return;
  }
  disarmSwallow();
  event.preventDefault();
  event.stopImmediatePropagation();
}

function onSwallowUp(): void {
  window.removeEventListener('pointerup', onSwallowUp, true);
  swallowWaitsForUp = false;
  // the click comes right after the up; one that never comes must not eat the next real one
  window.setTimeout(disarmSwallow, 0);
}

function disarmSwallow(): void {
  swallowing = false;
  swallowWaitsForUp = false;
  window.removeEventListener('click', onSwallowedClick, true);
  window.removeEventListener('pointerup', onSwallowUp, true);
  window.removeEventListener('pointerdown', disarmSwallow, true);
}

/**
 * Eats the next `click`. With `buttonHeld` the click comes only after the button is let go (Esc or a right click during a
 * drag, or an OS drag that owns the button). `trackPress` calls it by itself when a drag ends; a caller that ends the press
 * with `Press.stop()` calls it when it wants the click eaten.
 */
export function swallowNextClick(buttonHeld: boolean): void {
  disarmSwallow();
  swallowing = true;
  window.addEventListener('click', onSwallowedClick, true);
  if (buttonHeld) {
    swallowWaitsForUp = true;
    window.addEventListener('pointerup', onSwallowUp, true);
    // a new press means the old one is over without a click
    window.addEventListener('pointerdown', disarmSwallow, true);
  } else {
    window.setTimeout(() => {
      if (swallowing && !swallowWaitsForUp) {
        disarmSwallow();
      }
    }, 0);
  }
}

/** How long a right click that cancelled a drag keeps its menu away, in ms (the menu comes on the button's release, which may be late). */
const MENU_SWALLOW_MS = 1500;

/** The right click that cancelled a drag must not open the object's menu: the next `contextmenu` is eaten (a new press or the timeout ends the watch). */
function swallowContextMenu(): void {
  const stop = (): void => {
    window.removeEventListener('contextmenu', eat, true);
    window.removeEventListener('pointerdown', stop, true);
    window.clearTimeout(timer);
  };
  const eat = (event: Event): void => {
    event.preventDefault();
    event.stopImmediatePropagation();
    stop();
  };
  const timer = window.setTimeout(stop, MENU_SWALLOW_MS);
  window.addEventListener('contextmenu', eat, true);
  window.addEventListener('pointerdown', stop, true);
}

/** How many presses are drags right now (past the slop, not yet ended). */
let drags = 0;

/**
 * Whether a drag is under way anywhere (a `trackPress` press past its slop, not yet ended). Esc then ends only that drag, so every
 * capture-phase Esc handler of a layer (the viewer, a window) stands down while this is true and leaves the key to the press.
 */
export function dragIsLive(): boolean {
  return drags > 0;
}

/** How a press ended: the button went up, the browser cancelled the pointer (or the window lost it), Esc, or a right click. */
export type PressEnd = 'up' | 'cancel' | 'esc' | 'right';

/** What `trackPress` is given besides the press itself. */
export interface PressOptions {
  /** The element that holds the pointer capture once the press is a drag (default `<html>`: a tile unmounts on scroll and on `frame.created`). */
  captureEl?: HTMLElement;
  /** The press is a drag from its first pixel (the middle button's pan): the pointer is captured at once and Esc ends it before any move. */
  immediate?: boolean;
  /** `'x'`: only travel along the x axis counts towards the slop (a row of circles); default: any direction. */
  axis?: 'x';
  /** The pointer moved, past the slop (the first call is the one that crossed it). */
  onMove?: (event: PointerEvent) => void;
  /**
   * The press ended (not when the owner called `stop`). By then the listeners are gone, the capture is released and, for a drag,
   * the click that follows is already being eaten. `event` is the pointer event that ended it, when there was one.
   */
  onEnd: (end: { how: PressEnd; moved: boolean; event?: PointerEvent }) => void;
}

/** A press being followed. */
export interface Press {
  /** The pointer has travelled past the slop: the press is a drag now. */
  readonly moved: boolean;
  /** Ends the press quietly: the listeners go and the capture is released; `onEnd` is not called and no click is eaten. Does nothing once the press has ended. */
  stop: () => void;
  /** Ends the press as a browser cancel would (`onEnd` with `'cancel'`; a drag eats its click). Does nothing once the press has ended. */
  cancel: () => void;
}

/** Adds a window listener; answers the function that takes it away again. */
function on<K extends keyof WindowEventMap>(
  type: K,
  handler: (event: WindowEventMap[K]) => void,
  capture = false,
): () => void {
  window.addEventListener(type, handler, capture);
  return () => {
    window.removeEventListener(type, handler, capture);
  };
}

/** The handlers of a press, by the event that calls each. */
interface PressHandlers {
  onMove: (event: PointerEvent) => void;
  onUp: (event: PointerEvent) => void;
  onCancel: () => void;
  onRight: (event: MouseEvent) => void;
  onKey: (event: KeyboardEvent) => void;
}

/** Listens for everything that moves or ends a press (the window, and `captureEl` losing the pointer); answers the function that stops. */
function bind(captureEl: HTMLElement, handlers: PressHandlers): () => void {
  const { onMove, onUp, onCancel, onRight, onKey } = handlers;
  const off = [
    on('pointermove', onMove, true),
    on('pointerup', onUp, true),
    on('pointercancel', onCancel, true),
    on('pointerdown', onRight, true),
    on('contextmenu', onRight, true),
    on('keydown', onKey, true),
    on('blur', onCancel),
  ];
  captureEl.addEventListener('lostpointercapture', onCancel);
  return () => {
    off.forEach((undo) => {
      undo();
    });
    captureEl.removeEventListener('lostpointercapture', onCancel);
  };
}

/** Whether a move has taken the press past the slop (along the x axis only with `axis: 'x'`) from where `start` began. */
function slopOf(start: PointerEvent, axis: 'x' | undefined): (next: PointerEvent) => boolean {
  return (next) => {
    const dx = next.clientX - start.clientX;
    const dy = next.clientY - start.clientY;
    return (axis === 'x' ? Math.abs(dx) : Math.hypot(dx, dy)) >= CARRY_SLOP;
  };
}

/** A drag has begun: it is counted (`dragIsLive`) and `el` captures the pointer `pointerId`. */
function beginDrag(el: HTMLElement, pointerId: number): void {
  drags += 1;
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // the pointer is gone already: its up or cancel ends the press
  }
}

/** The right button is what this event pressed, or it is down. */
function rightHeld(event: MouseEvent): boolean {
  return event.button === 2 || (event.buttons & 2) !== 0;
}

/**
 * What a drag that ended as `how` leaves behind: the click that follows it is eaten (after Esc or a right click the button is
 * still down, so the click comes only with its release), and so is the menu of a right click whose `contextmenu` is still to come.
 */
function afterDrag(how: PressEnd, menuEaten: boolean): void {
  swallowNextClick(how === 'esc' || how === 'right');
  if (how === 'right' && !menuEaten) {
    swallowContextMenu();
  }
}

/** The press has ended: a drag stops counting (`wasDrag`) and `el` lets go of the pointer `pointerId` if it holds it. */
function endDrag(el: HTMLElement, pointerId: number, wasDrag: boolean): void {
  if (wasDrag) {
    drags -= 1;
  }
  try {
    if (el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // the pointer is gone already
  }
}

/**
 * Follows a mouse, finger or pen press from its `pointerdown` until it ends — the one lifecycle of every drag in the SPA
 * (the carry of frames, the reference circles, the project rows). The caller decides whether the press is one to follow
 * (pointer type, button, what was pressed) and calls this from `pointerdown`.
 *
 * Under {@link CARRY_SLOP} px of travel nothing happens and the click stays the owner's. Past it the press is a drag: the
 * `captureEl` captures the pointer and `onMove` hears every move. It ends with `onEnd` on the button's release, on
 * `pointercancel`, a lost capture or a window blur (`'up'` / `'cancel'`), on Esc (the key never reaches anything else) and on a
 * right click (`'esc'` / `'right'`, the object's menu stays shut); only a drag ends on Esc or a right click, a press that has not
 * moved is left alone. After any drag the next mouse `click` is eaten, wherever it ended, so the release never selects or opens
 * what is under it (a click with no press behind it, `detail` 0 — Enter, Space, a script — passes). `immediate` makes the press a drag from
 * the first pixel (the middle button pans at once), so Esc ends it before any move.
 */
export function trackPress(event: PointerEvent, options: PressOptions): Press {
  const { pointerId } = event;
  const captureEl = options.captureEl ?? document.documentElement;
  const passedSlop = slopOf(event, options.axis);
  let moved = options.immediate === true;
  let live = true;
  let menuEaten = false;
  if (moved) {
    beginDrag(captureEl, pointerId);
  }

  function onMove(next: PointerEvent): void {
    if (next.pointerId !== pointerId) {
      return;
    }
    // a second button pressed while the first is held reports as a move, not a press
    if (moved && rightHeld(next)) {
      onRight(next);
      return;
    }
    if (!moved) {
      if (!passedSlop(next)) {
        return;
      }
      moved = true;
      beginDrag(captureEl, pointerId);
    }
    options.onMove?.(next);
  }

  function onUp(next: PointerEvent): void {
    if (next.pointerId === pointerId) {
      finish('up', next);
    }
  }

  function onRight(next: PointerEvent | MouseEvent): void {
    // the menu's event is a right click whatever it says (Chromium types it a PointerEvent; the menu key's has no button 2)
    if (!moved || (next.type !== 'contextmenu' && !rightHeld(next))) {
      return;
    }
    next.preventDefault();
    if (next.type === 'contextmenu') {
      next.stopImmediatePropagation();
      menuEaten = true;
    }
    finish('right');
  }

  function onKey(next: KeyboardEvent): void {
    if (moved && isEscape(next)) {
      next.preventDefault();
      next.stopImmediatePropagation();
      finish('esc');
    }
  }

  const onCancel = (): void => {
    finish('cancel');
  };
  const unbind = bind(captureEl, { onMove, onUp, onCancel, onRight, onKey });

  /** The listeners go first: releasing the capture fires `lostpointercapture`, which must not re-enter. */
  function stop(): void {
    if (live) {
      live = false;
      unbind();
      endDrag(captureEl, pointerId, moved);
    }
  }

  function finish(how: PressEnd, ended?: PointerEvent): void {
    if (!live) {
      return;
    }
    stop();
    if (moved) {
      afterDrag(how, menuEaten);
    }
    options.onEnd({ how, moved, ...(ended === undefined ? {} : { event: ended }) });
  }

  return {
    get moved() {
      return moved;
    },
    stop,
    cancel: onCancel,
  };
}
