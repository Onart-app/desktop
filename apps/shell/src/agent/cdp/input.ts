/**
 * `POST /input`: trusted input through `Input.dispatch*`, never synthetic DOM events.
 * A selector resolves to the centre of its box after `scrollIntoViewIfNeeded`; the answer says
 * which point was used. HTML5 drags go through `Input.setInterceptDrags` and `dispatchDragEvent`.
 * `press`, `move` and `lift` are one drag in three calls, so a check can look at the page while the button is down.
 * Live: a drag is intercepted in a `--browser` instance (a shell instance refuses the OS drag);
 * keys reach the page, never Electron's menu accelerators.
 */
import { isRecord } from '@onart/contracts/light';

import {
  bodyObject,
  firstRefusal,
  numberIn,
  oneOf,
  optionalString,
  refused,
  stringList,
  unwrap,
} from '../params.ts';
import { asRecord, fieldOf, isFiniteNumber } from '../values.ts';
import {
  isRefusal,
  liftHeld,
  mouse,
  moveAlong,
  moveHeld,
  pressDown,
  resolvePoint,
} from './pointer.ts';
import { modifierMask, parseChord } from './keys.ts';

import type { Parsed } from '../params.ts';
import type {
  InputRefusal,
  LiftAction,
  MoveAction,
  Outcome,
  Point,
  PressAction,
  Target,
} from './pointer.ts';
import type { CdpSession } from './session.ts';

type Button = 'left' | 'right' | 'middle';

/** One input action, validated. */
export type InputAction =
  | {
      readonly action: 'click';
      readonly target: Target;
      readonly button: Button;
      readonly count: number;
      readonly modifiers: number;
    }
  | { readonly action: 'hover'; readonly target: Target }
  | { readonly action: 'tap'; readonly target: Target }
  | { readonly action: 'key'; readonly chord: string }
  | { readonly action: 'type'; readonly text: string; readonly insert: boolean }
  | {
      readonly action: 'wheel';
      readonly x: number;
      readonly y: number;
      readonly dx: number;
      readonly dy: number;
    }
  | {
      readonly action: 'drag';
      readonly from: Target;
      readonly to: Target;
      readonly steps: number;
      readonly modifiers: number;
    }
  | PressAction
  | MoveAction
  | LiftAction;

type ActionName = InputAction['action'];
type Source = Record<string, unknown>;

const BUTTONS: readonly Button[] = ['left', 'right', 'middle'];
const ACTIONS: readonly ActionName[] = [
  'click',
  'hover',
  'tap',
  'key',
  'type',
  'wheel',
  'drag',
  'press',
  'move',
  'lift',
];
const MAX_TEXT = 2000;
const COORD = { min: -100_000, max: 100_000, fallback: 0 } as const;
const STEPS = { min: 1, max: 100, fallback: 10 } as const;

const pointOf = (source: Source): Point | undefined => {
  const { x, y } = source;
  return isFiniteNumber(x) && isFiniteNumber(y) ? { x, y } : undefined;
};

const targetOf = (source: Source): Parsed<Target> => {
  const selector = optionalString(source, 'selector', 2000);
  if (refused(selector)) return selector;
  if (selector.value !== undefined) return { value: { selector: selector.value } };
  const point = pointOf(source);
  return point === undefined ? { error: 'give a selector, or x and y' } : { value: point };
};

const endOf = (source: Source, key: string): Parsed<Target> => {
  const value = source[key];
  if (typeof value === 'string' && value !== '') return { value: { selector: value } };
  if (isRecord(value)) return targetOf(value);
  return { error: `${key} must be a selector or {x, y}` };
};

const modifiersOf = (source: Source): Parsed<number> => {
  if (source.modifiers === undefined) return { value: 0 };
  const names = stringList(source.modifiers);
  if (names === undefined) return { error: 'modifiers must be a list of names' };
  const mask = modifierMask(names);
  return typeof mask === 'number' ? { value: mask } : mask;
};

/** `modifiers` when the body names them, else undefined: a later call of a held drag then keeps the press's. */
const optionalModifiers = (source: Source): Parsed<number | undefined> =>
  source.modifiers === undefined ? { value: undefined } : modifiersOf(source);

const parseClick = (source: Source): Parsed<InputAction> => {
  const target = targetOf(source);
  const button = oneOf(source, 'button', BUTTONS, 'left');
  const count = numberIn(source, 'count', { min: 1, max: 3, fallback: 1 });
  const modifiers = modifiersOf(source);
  const problem = firstRefusal(target, button, count, modifiers);
  if (problem) return problem;
  return {
    value: {
      action: 'click',
      target: unwrap(target),
      button: unwrap(button),
      count: Math.trunc(unwrap(count)),
      modifiers: unwrap(modifiers),
    },
  };
};

const parseDrag = (source: Source): Parsed<InputAction> => {
  const from = endOf(source, 'from');
  const to = endOf(source, 'to');
  const steps = numberIn(source, 'steps', STEPS);
  const modifiers = modifiersOf(source);
  const problem = firstRefusal(from, to, steps, modifiers);
  if (problem) return problem;
  return {
    value: {
      action: 'drag',
      from: unwrap(from),
      to: unwrap(to),
      steps: Math.trunc(unwrap(steps)),
      modifiers: unwrap(modifiers),
    },
  };
};

const parseMove = (source: Source): Parsed<InputAction> => {
  const target = targetOf(source);
  const steps = numberIn(source, 'steps', STEPS);
  const modifiers = optionalModifiers(source);
  const problem = firstRefusal(target, steps, modifiers);
  if (problem) return problem;
  return {
    value: {
      action: 'move',
      target: unwrap(target),
      steps: Math.trunc(unwrap(steps)),
      modifiers: unwrap(modifiers),
    },
  };
};

/** `lift` with no selector and no point releases where the press stands. */
const parseLift = (source: Source): Parsed<InputAction> => {
  const modifiers = optionalModifiers(source);
  if (refused(modifiers)) return modifiers;
  if (['selector', 'x', 'y'].every((key) => source[key] === undefined)) {
    return { value: { action: 'lift', target: undefined, modifiers: modifiers.value } };
  }
  const target = targetOf(source);
  return refused(target)
    ? target
    : { value: { action: 'lift', target: target.value, modifiers: modifiers.value } };
};

const parseKey = (source: Source): Parsed<InputAction> => {
  const chord = optionalString(source, 'key', 100);
  if (refused(chord)) return chord;
  if (chord.value === undefined)
    return { error: 'key must be a chord such as "Ctrl+=" or "Enter"' };
  const spec = parseChord(chord.value);
  return 'error' in spec ? spec : { value: { action: 'key', chord: chord.value } };
};

const parseType = (source: Source): Parsed<InputAction> => {
  const { text } = source;
  if (typeof text !== 'string' || text === '' || text.length > MAX_TEXT) {
    return { error: `text must be 1 to ${String(MAX_TEXT)} characters` };
  }
  return { value: { action: 'type', text, insert: source.insert === true } };
};

const parseWheel = (source: Source): Parsed<InputAction> => {
  const x = numberIn(source, 'x', COORD);
  const y = numberIn(source, 'y', COORD);
  const dx = numberIn(source, 'dx', COORD);
  const dy = numberIn(source, 'dy', COORD);
  const problem = firstRefusal(x, y, dx, dy);
  if (problem) return problem;
  return { value: { action: 'wheel', x: unwrap(x), y: unwrap(y), dx: unwrap(dx), dy: unwrap(dy) } };
};

const parsePointer =
  (action: 'hover' | 'tap') =>
  (source: Source): Parsed<InputAction> => {
    const target = targetOf(source);
    return refused(target) ? target : { value: { action, target: target.value } };
  };

const parsePress = (source: Source): Parsed<InputAction> => {
  const target = targetOf(source);
  const modifiers = modifiersOf(source);
  const problem = firstRefusal(target, modifiers);
  if (problem) return problem;
  return { value: { action: 'press', target: unwrap(target), modifiers: unwrap(modifiers) } };
};

const PARSERS: Readonly<Record<ActionName, (source: Source) => Parsed<InputAction>>> = {
  click: parseClick,
  hover: parsePointer('hover'),
  tap: parsePointer('tap'),
  key: parseKey,
  type: parseType,
  wheel: parseWheel,
  drag: parseDrag,
  press: parsePress,
  move: parseMove,
  lift: parseLift,
};

/** Whether a run came to a refusal. */
export const wasRefused = (result: Outcome): result is InputRefusal => isRefusal(result);

/** Validates a request body as one input action. */
export const parseInput = (body: unknown): Parsed<InputAction> => {
  const source = bodyObject(body);
  if (refused(source)) return source;
  const action = oneOf(source.value, 'action', ACTIONS, 'click');
  return refused(action) ? action : PARSERS[action.value](source.value);
};

const click = async (
  cdp: CdpSession,
  action: Extract<InputAction, { action: 'click' }>,
): Promise<Outcome> => {
  const point = await resolvePoint(cdp, action.target);
  if (isRefusal(point)) return point;
  const base = { button: action.button, modifiers: action.modifiers };
  await mouse(cdp, 'mouseMoved', point, { modifiers: action.modifiers });
  for (let count = 1; count <= action.count; count += 1) {
    await mouse(cdp, 'mousePressed', point, { ...base, clickCount: count });
    await mouse(cdp, 'mouseReleased', point, { ...base, clickCount: count });
  }
  return { points: [point] };
};

const hover = async (
  cdp: CdpSession,
  action: Extract<InputAction, { action: 'hover' }>,
): Promise<Outcome> => {
  const point = await resolvePoint(cdp, action.target);
  if (isRefusal(point)) return point;
  await mouse(cdp, 'mouseMoved', point);
  return { points: [point] };
};

const tap = async (
  cdp: CdpSession,
  action: Extract<InputAction, { action: 'tap' }>,
): Promise<Outcome> => {
  const point = await resolvePoint(cdp, action.target);
  if (isRefusal(point)) return point;
  const touch = (type: string, touchPoints: readonly Point[]): Promise<unknown> =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [{ x: point.x, y: point.y }]);
  await touch('touchEnd', []);
  return { points: [point] };
};

const keyEvents = async (cdp: CdpSession, chord: string): Promise<void> => {
  const spec = parseChord(chord);
  if ('error' in spec) throw new Error(spec.error);
  const down = {
    key: spec.key,
    code: spec.code,
    windowsVirtualKeyCode: spec.windowsVirtualKeyCode,
    modifiers: spec.modifiers,
  };
  await cdp.send('Input.dispatchKeyEvent', {
    ...down,
    type: spec.text === undefined ? 'rawKeyDown' : 'keyDown',
    ...(spec.text === undefined ? {} : { text: spec.text }),
  });
  await cdp.send('Input.dispatchKeyEvent', { ...down, type: 'keyUp' });
};

const press = async (
  cdp: CdpSession,
  action: Extract<InputAction, { action: 'key' }>,
): Promise<Outcome> => {
  await keyEvents(cdp, action.chord);
  return { points: [] };
};

/** Key names for the characters a chord cannot spell. */
const KEY_NAMES: Readonly<Record<string, string>> = { '\n': 'Enter', ' ': 'Space' };

/** The chord that types `char`: its key name, or Shift and the letter for a capital. */
const chordFor = (char: string): string =>
  KEY_NAMES[char] ?? (char === char.toLowerCase() ? char : `Shift+${char}`);

/** Types one character with key events; a character with no key (Cyrillic, symbols) is inserted instead. */
const typeChar = async (cdp: CdpSession, char: string): Promise<void> => {
  const chord = chordFor(char);
  if ('error' in parseChord(chord)) await cdp.send('Input.insertText', { text: char });
  else await keyEvents(cdp, chord);
};

const typeText = async (
  cdp: CdpSession,
  action: Extract<InputAction, { action: 'type' }>,
): Promise<Outcome> => {
  if (action.insert) await cdp.send('Input.insertText', { text: action.text });
  else for (const char of action.text) await typeChar(cdp, char);
  return { points: [] };
};

const wheel = async (
  cdp: CdpSession,
  action: Extract<InputAction, { action: 'wheel' }>,
): Promise<Outcome> => {
  await mouse(cdp, 'mouseWheel', action, { deltaX: action.dx, deltaY: action.dy });
  return { points: [{ x: action.x, y: action.y }] };
};

/** Finishes an HTML5 drag the page started: enter, over and drop at `to` with the intercepted data. */
const dropIntercepted = async (cdp: CdpSession, to: Point, data: unknown): Promise<void> => {
  if (data === undefined) return;
  for (const type of ['dragEnter', 'dragOver', 'drop']) {
    await cdp.send('Input.dispatchDragEvent', { type, x: to.x, y: to.y, data });
  }
};

const interceptDrags = (cdp: CdpSession, enabled: boolean): Promise<boolean> =>
  cdp.send('Input.setInterceptDrags', { enabled }).then(
    () => true,
    () => false,
  );

const drag = async (
  cdp: CdpSession,
  action: Extract<InputAction, { action: 'drag' }>,
): Promise<Outcome> => {
  const from = await resolvePoint(cdp, action.from);
  if (isRefusal(from)) return from;
  const to = await resolvePoint(cdp, action.to);
  if (isRefusal(to)) return to;
  let data: unknown;
  const stop = cdp.onEvent((method, params) => {
    if (method === 'Input.dragIntercepted') data = fieldOf(asRecord(params), 'data');
  });
  const intercepting = await interceptDrags(cdp, true);
  try {
    const { modifiers } = action;
    await mouse(cdp, 'mouseMoved', from, { modifiers });
    await mouse(cdp, 'mousePressed', from, {
      button: 'left',
      buttons: 1,
      clickCount: 1,
      modifiers,
    });
    await moveAlong(cdp, { from, to, steps: action.steps, modifiers });
    await dropIntercepted(cdp, to, data);
    await mouse(cdp, 'mouseReleased', to, { button: 'left', clickCount: 1, modifiers });
  } finally {
    stop();
    if (intercepting) await interceptDrags(cdp, false);
  }
  return { points: [from, to], intercepted: data !== undefined };
};

type Runners = {
  readonly [K in ActionName]: (
    cdp: CdpSession,
    action: Extract<InputAction, { action: K }>,
  ) => Promise<Outcome>;
};

const RUNNERS: Runners = {
  click,
  hover,
  tap,
  key: press,
  type: typeText,
  wheel,
  drag,
  press: pressDown,
  move: moveHeld,
  lift: liftHeld,
};

/** Performs one action; a selector that matches nothing is a refusal, a protocol failure a rejection. */
export const runInput = (cdp: CdpSession, action: InputAction): Promise<Outcome> =>
  (RUNNERS[action.action] as (cdp: CdpSession, action: InputAction) => Promise<Outcome>)(
    cdp,
    action,
  );
