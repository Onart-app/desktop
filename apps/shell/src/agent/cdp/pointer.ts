/**
 * The pointer of `POST /input`: the points an action lands on, the mouse events it sends, and the
 * left button held down between a `press` and a `lift`: a held drag is several calls, and the page sees the pointer
 * events in between (a toast, a cursor, a carry that must be seen to be checked).
 */
import { boxOfSelector, boxOfText, centreOf } from './dom.ts';

import type { CdpSession } from './session.ts';

/** Where an action lands: a selector's centre, or a point in CSS pixels. */
export type Target = { readonly selector: string } | { readonly x: number; readonly y: number };

/** A point in CSS pixels. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What a run answers: the points used and whether an HTML5 drag was intercepted. */
export interface InputResult {
  readonly points: readonly Point[];
  readonly intercepted?: boolean;
}

/** A run that could not land: the HTTP status and the machine code. */
export interface InputRefusal {
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

/** What a run came to: the points it used, or a refusal. */
export type Outcome = InputResult | InputRefusal;

/** Whether `value` is a refusal. */
export const isRefusal = (value: object): value is InputRefusal => 'code' in value;

/** A selector that starts with this is not CSS: it names the words an element shows. */
const TEXT_PREFIX = 'text=';

/** The centre of the only visible element that shows `words`; none, or several, is a refusal that says so. */
const textPoint = async (cdp: CdpSession, words: string): Promise<Point | InputRefusal> => {
  const { count, rect } = await boxOfText(cdp, words);
  if (count === 1 && rect !== undefined) return centreOf(rect);
  if (count === 0) {
    return { status: 404, code: 'not-found', message: `no visible element shows "${words}"` };
  }
  return {
    status: 409,
    code: 'ambiguous',
    message: `${String(count)} visible elements show "${words}": give more of the words, or a CSS selector`,
  };
};

/**
 * The point a target stands for; a selector is scrolled into view first, and one with no box is a 404 refusal.
 * `text=<words>` is the only visible element that shows the words (the innermost one; none or several refuse).
 */
export const resolvePoint = async (
  cdp: CdpSession,
  target: Target,
): Promise<Point | InputRefusal> => {
  if ('x' in target) return target;
  if (target.selector.startsWith(TEXT_PREFIX)) {
    return textPoint(cdp, target.selector.slice(TEXT_PREFIX.length));
  }
  const box = await boxOfSelector(cdp, target.selector, true);
  if (box === undefined) {
    return {
      status: 404,
      code: 'not-found',
      message: `nothing with a box matches ${target.selector}`,
    };
  }
  return centreOf(box);
};

/** One `Input.dispatchMouseEvent`. */
export const mouse = (
  cdp: CdpSession,
  type: string,
  point: Point,
  extra: Record<string, unknown> = {},
): Promise<unknown> =>
  cdp.send('Input.dispatchMouseEvent', { type, x: point.x, y: point.y, ...extra });

const between = (from: Point, to: Point, fraction: number): Point => ({
  x: from.x + (to.x - from.x) * fraction,
  y: from.y + (to.y - from.y) * fraction,
});

/** A drag's travel: the points, the number of moves, and the CDP modifier bitmask held on each. */
export interface Travel {
  readonly from: Point;
  readonly to: Point;
  readonly steps: number;
  readonly modifiers: number;
}

/**
 * Moves the pointer along `travel` with the left button down and its modifiers held: the page reads Ctrl and
 * Shift off the pointer events, so no key event is sent.
 */
export const moveAlong = async (cdp: CdpSession, travel: Travel): Promise<void> => {
  const { from, to, steps, modifiers } = travel;
  for (let step = 1; step <= steps; step += 1) {
    await mouse(cdp, 'mouseMoved', between(from, to, step / steps), {
      button: 'left',
      buttons: 1,
      modifiers,
    });
  }
};

/** `press`: the left button goes down at a target. */
export interface PressAction {
  readonly action: 'press';
  readonly target: Target;
  /** The CDP modifier bitmask held for the whole gesture, until a later call names its own. */
  readonly modifiers: number;
}

/** `move`: the pointer goes on to a target with the button down. */
export interface MoveAction {
  readonly action: 'move';
  readonly target: Target;
  readonly steps: number;
  /** The bitmask for this call; absent, the press's (or the last call's) stays held. */
  readonly modifiers: number | undefined;
}

/** `lift`: the button goes up at a target, or where the pointer stands. */
export interface LiftAction {
  readonly action: 'lift';
  readonly target: Target | undefined;
  /** The bitmask for this call; absent, the press's (or the last call's) stays held. */
  readonly modifiers: number | undefined;
}

/** Where the pointer stands, and the modifiers held, between a `press` and its `lift`. */
interface Held {
  readonly point: Point;
  readonly modifiers: number;
}

const held = new WeakMap<CdpSession, Held>();

/** The modifiers a call of a held drag uses: its own, else those the gesture already holds. */
const modifiersFor = (action: MoveAction | LiftAction, state: Held): number =>
  action.modifiers ?? state.modifiers;

const noPress = (): InputRefusal => ({
  status: 409,
  code: 'no-press',
  message: 'no button is held down: `press` first',
});

/** Presses the left button; a second press while one is held is a refusal. */
export const pressDown = async (cdp: CdpSession, action: PressAction): Promise<Outcome> => {
  if (held.has(cdp)) {
    return { status: 409, code: 'press-open', message: 'a button is already held: `lift` first' };
  }
  const point = await resolvePoint(cdp, action.target);
  if (isRefusal(point)) return point;
  const { modifiers } = action;
  await mouse(cdp, 'mouseMoved', point, { modifiers });
  await mouse(cdp, 'mousePressed', point, {
    button: 'left',
    buttons: 1,
    clickCount: 1,
    modifiers,
  });
  held.set(cdp, { point, modifiers });
  return { points: [point] };
};

/** Moves the held pointer to a target. */
export const moveHeld = async (cdp: CdpSession, action: MoveAction): Promise<Outcome> => {
  const state = held.get(cdp);
  if (state === undefined) return noPress();
  const to = await resolvePoint(cdp, action.target);
  if (isRefusal(to)) return to;
  const modifiers = modifiersFor(action, state);
  await moveAlong(cdp, { from: state.point, to, steps: action.steps, modifiers });
  held.set(cdp, { point: to, modifiers });
  return { points: [state.point, to] };
};

/** Releases the held button; a target that matches nothing keeps the press open. */
export const liftHeld = async (cdp: CdpSession, action: LiftAction): Promise<Outcome> => {
  const state = held.get(cdp);
  if (state === undefined) return noPress();
  const at = action.target === undefined ? state.point : await resolvePoint(cdp, action.target);
  if (isRefusal(at)) return at;
  held.delete(cdp);
  const modifiers = modifiersFor(action, state);
  await mouse(cdp, 'mouseReleased', at, { button: 'left', clickCount: 1, modifiers });
  return { points: [at] };
};
