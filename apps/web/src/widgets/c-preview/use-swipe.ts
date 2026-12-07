import { nextTick, onScopeDispose, reactive } from 'vue';

import {
  AXIS_LOCK_PX,
  chromeFade,
  classify,
  closesSheet,
  lockAxis,
  sheetShift,
  trackOffset,
  velocityOf,
} from './swipe.ts';

import type { Axis, Sample, SwipeContext, SwipeOutcome } from './swipe.ts';

/** What a committed gesture asks the preview to do (a spring back asks for nothing). */
export type SwipeCommit = Exclude<SwipeOutcome, 'back'>;

/**
 * Where a gesture stands, for the stylesheet: `rest` and `drag` move with no transition, `spring` goes
 * back at the `slow` duration and `commit` runs out at the `swipe` duration.
 */
export type SwipePhase = 'rest' | 'drag' | 'spring' | 'commit';

/** What the picture, the sheet and the chrome show right now, in px except `fade`. */
export interface SwipeState {
  phase: SwipePhase;
  /** The track's sideways offset. */
  x: number;
  /** How far the picture is pulled down. */
  y: number;
  /** How far the closed sheet is lifted (zero or negative). */
  sheet: number;
  /** How much of the chrome is gone (0 to 1). */
  fade: number;
}

/** What `useSwipe` asks of the component. */
export interface SwipeEnv {
  /** Swipes are on; they are off at 100 % (the picture then pans natively) and while the sheet is open. */
  enabled: () => boolean;
  /** The stage's and the sheet's sizes and which neighbours exist, read when a gesture locks its axis. */
  measure: () => SwipeContext;
  /** How long a commit runs, in ms, read from the stylesheet once the commit's class is on (0 under reduced motion). */
  commitMs: () => number;
  /** A gesture was committed; for a step the preview then calls `reset` once the new frame is drawn. */
  onCommit: (what: SwipeCommit) => void;
}

/** The stage's pointer handlers and what they show. */
export interface Swipe {
  state: SwipeState;
  /** `pointerdown`. */
  down: (event: PointerEvent) => void;
  /** `pointermove`. */
  move: (event: PointerEvent) => void;
  /** `pointerup`: how the sequence ended. */
  up: (event: PointerEvent) => SwipeEnd;
  /** `pointercancel` (the browser took the gesture for a scroll or a zoom): springs back. */
  cancelled: (event: PointerEvent) => void;
  /** Lets go of the gesture and springs back (a long press took the finger). */
  cancel: () => void;
  /** Back to rest at once, for the new frame that has just been drawn. */
  reset: () => void;
}

/** How a pointer sequence on the stage ended. */
export type SwipeEnd = 'tap' | 'swipe' | 'none';

/** What the lifted finger on a finger-sized screen can mean: the mouse never swipes (it has keys and a wheel). */
const touchLike = (event: PointerEvent): boolean =>
  event.pointerType === 'touch' || event.pointerType === 'pen';

const zero = (phase: SwipePhase): SwipeState => ({ phase, x: 0, y: 0, sheet: 0, fade: 0 });

/** How many readings of the finger are kept for its speed. */
const KEPT_SAMPLES = 12;

/** What a finger's reading is worth as a sample. */
const sampleOf = (event: PointerEvent): Sample => ({
  t: event.timeStamp,
  x: event.clientX,
  y: event.clientY,
});

/** Where the picture, the sheet and the chrome stand for a drag of (`dx`, `dy`) along the locked `axis`. */
function follow(axis: Axis, dx: number, dy: number, measured: SwipeContext): SwipeState {
  if (axis === 'x') {
    return { ...zero('drag'), x: trackOffset('x', dx, measured) };
  }
  if (dy > 0) {
    const y = trackOffset('y', dy, measured);
    return { ...zero('drag'), y, fade: chromeFade(y, measured) };
  }
  return { ...zero('drag'), sheet: sheetShift(dy, measured) };
}

/** Where a committed gesture lands the picture: a neighbour's place, or off the bottom of the stage. */
function landing(what: Exclude<SwipeCommit, 'open'>, measured: SwipeContext): SwipeState {
  if (what === 'close') {
    return { ...zero('commit'), y: measured.height, fade: 1 };
  }
  return { ...zero('commit'), x: what === 'next' ? -measured.width : measured.width };
}

/** The state machine behind `useSwipe`: one pointer sequence at a time, the rest is `swipe.ts`. */
class StageGesture {
  readonly state = reactive<SwipeState>(zero('rest'));
  private readonly fingers = new Set<number>();
  private pointer: number | null = null;
  private from = { x: 0, y: 0 };
  private samples: Sample[] = [];
  private axis: Axis | null = null;
  private moved = false;
  private blocked = false;
  private context: SwipeContext | null = null;
  private timer = 0;
  /** Counts the commits and resets, so a late timer of an old commit does nothing. */
  private epoch = 0;

  private readonly env: SwipeEnv;

  constructor(env: SwipeEnv) {
    this.env = env;
  }

  private show(next: SwipeState): void {
    Object.assign(this.state, next);
  }

  private forget(): void {
    this.pointer = null;
    this.axis = null;
    this.moved = false;
    this.context = null;
    this.samples = [];
  }

  private lift(event: PointerEvent): boolean {
    this.fingers.delete(event.pointerId);
    const was = this.blocked;
    if (this.fingers.size === 0) {
      this.blocked = false;
    }
    return was;
  }

  dispose(): void {
    clearTimeout(this.timer);
  }

  reset(): void {
    this.epoch += 1;
    clearTimeout(this.timer);
    this.forget();
    this.show(zero('rest'));
  }

  cancel(): void {
    if (this.state.phase !== 'commit') {
      this.forget();
      this.show(zero('spring'));
    }
  }

  cancelled(event: PointerEvent): void {
    this.lift(event);
    if (event.pointerId === this.pointer) {
      this.cancel();
    }
  }

  down(event: PointerEvent): void {
    if (!touchLike(event)) {
      return;
    }
    this.fingers.add(event.pointerId);
    if (this.fingers.size > 1) {
      // a second finger: this is no swipe; wait for every finger to lift
      this.blocked = true;
      this.cancel();
    } else if (this.state.phase !== 'commit') {
      this.blocked = false;
      this.forget();
      this.pointer = event.pointerId;
      this.from = { x: event.clientX, y: event.clientY };
      this.samples = [sampleOf(event)];
    }
  }

  move(event: PointerEvent): void {
    if (this.blocked || event.pointerId !== this.pointer) {
      return;
    }
    this.samples = [...this.samples, sampleOf(event)].slice(-KEPT_SAMPLES);
    const dx = event.clientX - this.from.x;
    const dy = event.clientY - this.from.y;
    if (this.axis === null) {
      this.moved ||= Math.hypot(dx, dy) >= AXIS_LOCK_PX;
      this.axis = this.env.enabled() ? lockAxis(dx, dy) : null;
      if (this.axis === null) {
        return;
      }
      this.context = this.env.measure();
    }
    this.show(follow(this.axis, dx, dy, this.context ?? this.env.measure()));
  }

  up(event: PointerEvent): SwipeEnd {
    const wasBlocked = this.lift(event);
    if (wasBlocked || event.pointerId !== this.pointer) {
      return 'none';
    }
    this.samples.push(sampleOf(event));
    const { axis, context, samples } = this;
    const tap = !this.moved;
    this.forget();
    if (axis === null || context === null) {
      return tap ? 'tap' : 'none';
    }
    const delta = axis === 'x' ? event.clientX - this.from.x : event.clientY - this.from.y;
    const outcome = classify(axis, delta, velocityOf(samples, axis), context);
    if (outcome === 'back') {
      this.show(zero('spring'));
    } else {
      this.commit(outcome, context);
    }
    return 'swipe';
  }

  private commit(what: SwipeCommit, measured: SwipeContext): void {
    if (what === 'open') {
      // the sheet's own open state takes over from where the finger left it
      this.show(zero('rest'));
      this.env.onCommit(what);
      return;
    }
    this.show(landing(what, measured));
    clearTimeout(this.timer);
    this.epoch += 1;
    const mine = this.epoch;
    // the commit's class is on the track once the DOM has been patched: its duration is read then
    void nextTick().then(() => {
      if (mine === this.epoch) {
        this.timer = window.setTimeout(() => {
          this.env.onCommit(what);
        }, this.env.commitMs());
      }
    });
  }
}

/**
 * The stage's swipes as pointer handlers: one finger or pen, the axis locked after 10 px.
 * Sideways the track follows 1:1 with a rubber band at the ends; down pulls the picture and fades the
 * chrome; up lifts the sheet. `up` tells a tap (for the double tap) from a swipe. A second finger or a
 * `pointercancel` springs back. The thresholds are the pure functions of `swipe.ts`.
 */
export function useSwipe(env: SwipeEnv): Swipe {
  const gesture = new StageGesture(env);
  onScopeDispose(() => {
    gesture.dispose();
  });
  return {
    state: gesture.state,
    down: (event) => {
      gesture.down(event);
    },
    move: (event) => {
      gesture.move(event);
    },
    up: (event) => gesture.up(event),
    cancelled: (event) => {
      gesture.cancelled(event);
    },
    cancel: () => {
      gesture.cancel();
    },
    reset: () => {
      gesture.reset();
    },
  };
}

/** What the open sheet's drag shows. */
export interface SheetDragState {
  dragging: boolean;
  /** How far the sheet is pulled down, in px. */
  y: number;
}

/** What `useSheetDrag` asks of the component. */
export interface SheetDragEnv {
  /** The sheet's height in px. */
  height: () => number;
  /** Whether the sheet's body is scrolled to its top: only then does a drag on the body pull the sheet. */
  atTop: () => boolean;
  /** The sheet was pulled far enough, or flicked: close it. */
  onClose: () => void;
}

/** The open sheet's pointer handlers. */
export interface SheetDrag {
  state: SheetDragState;
  /** `pointerdown` on the head (`head`) or the body of the sheet. */
  down: (event: PointerEvent, from: 'head' | 'body') => void;
  move: (event: PointerEvent) => void;
  up: (event: PointerEvent) => void;
  cancel: () => void;
}

/**
 * Closing the open sheet by hand: a drag down on its head, or on its body while that is scrolled to
 * the top, moves it with the finger; a quarter of its height or a flick down closes it, anything
 * less springs it back. A drag up is the body's own scroll.
 */
export function useSheetDrag(env: SheetDragEnv): SheetDrag {
  const state = reactive<SheetDragState>({ dragging: false, y: 0 });
  let pointer: number | null = null;
  let from = { x: 0, y: 0 };
  let samples: Sample[] = [];
  let pulling = false;

  const stop = (): void => {
    pointer = null;
    pulling = false;
    samples = [];
    state.dragging = false;
    state.y = 0;
  };

  const down = (event: PointerEvent, part: 'head' | 'body'): void => {
    if (!touchLike(event) || (part === 'body' && !env.atTop())) {
      return;
    }
    if (pointer !== null) {
      // a second finger
      stop();
      return;
    }
    pointer = event.pointerId;
    from = { x: event.clientX, y: event.clientY };
    samples = [{ t: event.timeStamp, x: event.clientX, y: event.clientY }];
  };

  const move = (event: PointerEvent): void => {
    if (event.pointerId !== pointer) {
      return;
    }
    samples = [...samples, { t: event.timeStamp, x: event.clientX, y: event.clientY }].slice(
      -KEPT_SAMPLES,
    );
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (!pulling) {
      const axis = lockAxis(dx, dy);
      if (axis === null) {
        return;
      }
      if (axis === 'x' || dy < 0) {
        // not ours: a sideways move, or the body scrolling up
        pointer = null;
        return;
      }
      pulling = true;
    }
    state.dragging = true;
    state.y = Math.max(0, dy);
  };

  const up = (event: PointerEvent): void => {
    if (event.pointerId !== pointer) {
      return;
    }
    samples.push({ t: event.timeStamp, x: event.clientX, y: event.clientY });
    const dy = event.clientY - from.y;
    const closes = pulling && closesSheet(dy, velocityOf(samples, 'y'), env.height());
    stop();
    if (closes) {
      env.onClose();
    }
  };

  return { state, down, move, up, cancel: stop };
}
