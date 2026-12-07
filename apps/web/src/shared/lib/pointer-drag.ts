import { readonly, ref, shallowRef } from 'vue';

import { swallowNextClick, trackPress } from './pointer-press.ts';
import { shellBridge } from './shell-bridge.ts';

import type { Press, PressEnd } from './pointer-press.ts';
import type { FrameId } from '@onart/contracts';
import type { Ref } from 'vue';

/** What is being dragged over the window: frames of the studio, or files from the disk. */
export type DragKind = 'frame' | 'file';

/** A place that takes frames carried by the pointer (the prompt field, the references zone, a project row). */
export interface DropTarget {
  /** What the target takes; the carry only ever offers `'frame'`. */
  readonly accepts: readonly DragKind[];
  /** The carry was released over the target; `grabbed` is the frame the press started on, when the owner of the carry named it. */
  onFrames: (ids: FrameId[], grabbed?: FrameId) => void;
  /** The pointer entered (`true`) or left (`false`) the target while carrying; `false` too when the carry ends over it. */
  onOver?: (over: boolean) => void;
}

const targets = new Map<Element, DropTarget>();
let hovered: DropTarget | undefined;

/**
 * Makes `el` a place that takes carried frames: it gets `data-drop-target` (the carry finds the target with `closest`) and
 * the registry entry. Give it an element that always exists (a wrapper); one that mounts only while a drag is on (a side of `c-drop-zone`)
 * counts from the pointer's next move. Returns the function that takes it away again (call it when the owner or the element unmounts).
 */
export function registerDropTarget(el: Element, target: DropTarget): () => void {
  targets.set(el, target);
  el.setAttribute('data-drop-target', '');
  return () => {
    if (targets.get(el) === target) {
      targets.delete(el);
      el.removeAttribute('data-drop-target');
    }
    if (hovered === target) {
      hovered = undefined;
    }
  };
}

/** The registered target under `el` that takes frames, if any. */
function targetAt(el: Element | null): DropTarget | undefined {
  const host = el?.closest('[data-drop-target]');
  const target = host === null || host === undefined ? undefined : targets.get(host);
  return target?.accepts.includes('frame') === true ? target : undefined;
}

function setHovered(next: DropTarget | undefined): void {
  if (next === hovered) {
    return;
  }
  const previous = hovered;
  hovered = next;
  previous?.onOver?.(false);
  next?.onOver?.(true);
}

/**
 * The ids of the drag the shell took over (the OS drag of the files). The OS drag that comes back into the window carries
 * only «Files», so the drop targets learn from here that it is frames of the studio. It is forgotten when the drag ends in
 * the window (drop, dragend), when `startDrag` settles (Electron's OS drag has no DOM drag source, so no `dragend` comes),
 * or at the next pointer press.
 */
const handed = ref<readonly FrameId[]>([]);

/** The frames of the OS drag the shell took over; empty when none is out. */
export const handedFrames: Readonly<Ref<readonly FrameId[]>> = readonly(handed);

/** Forgets the handed ids (the drag ended in the window, the shell failed, or the next press began). */
export function forgetHanded(): void {
  handed.value = [];
  window.removeEventListener('pointerdown', forgetHanded, true);
}

let handOvers = 0;

/** Remembers the ids of a hand-over; returns its serial number, so only its own end can forget them. */
function handedToShell(ids: readonly FrameId[]): number {
  handed.value = [...ids];
  window.addEventListener('pointerdown', forgetHanded, true);
  handOvers += 1;
  return handOvers;
}

/** Where the carried frames are and how many: `null` unless the pointer has moved past the slop (the badge and the drag kind read it). */
interface CarryView {
  count: number;
  x: number;
  y: number;
}
const view = ref<CarryView | null>(null);

/** The carry the user sees right now; `null` when none (`useDragBadge` and `useDragKind` read it, nothing else writes it). */
export const carryView: Readonly<Ref<Readonly<CarryView> | null>> = readonly(view);
/** The frames the pointer carries right now, or `null`: one array through the whole carry (it is set on every move, to the same value), so a view built on it is judged once. */
const carried = shallowRef<readonly FrameId[] | null>(null);

/** The frames the pointer carries right now (read-only view of the carry's ids), or `null` when none. */
export const carriedFrames: Readonly<Ref<readonly FrameId[] | null>> = readonly(carried);

/** How a carry ended, for the owner that asked to hear it (`CarryOptions.onEnd`). */
export interface CarryEnd {
  /** The pointer travelled past the slop: it was a carry, not a click. */
  moved: boolean;
  /** The button was let go (not Esc, a right click, `pointercancel`, a blur or the hand-over to the shell): the user means the place the pointer is at. */
  dropped: boolean;
  /** The release was over a registered {@link DropTarget}: that target takes the frames, the owner has nothing to place. */
  onTarget: boolean;
}

/** What `startCarry` needs besides the press: the failure hook and, for tests, the DOM it works on. */
export interface CarryOptions {
  /** The shell could not start the OS drag at the window's edge. */
  onFail: () => void;
  /** The element under a point (default `document.elementFromPoint`; happy-dom has no layout, so tests inject it). */
  hitTest?: (x: number, y: number) => Element | null;
  /** The element that holds the pointer capture (default `<html>`: a tile unmounts on scroll and on `frame.created`). */
  captureEl?: HTMLElement;
  /** The frame the press is on, among `ids` (a drag of a selection): a target that wants one frame takes this one. */
  grabbed?: FrameId;
  /** The pointer moved past the slop: its point, and whether a registered {@link DropTarget} is under it. The owner of the carry reads the gallery's reorder from here. */
  onMove?: (point: { x: number; y: number }, onTarget: boolean) => void;
  /** The carry ended, however it did (also a press that never moved, and the hand-over to the shell): the owner puts its state back. Called before a target's `onFrames`. */
  onEnd?: (end: CarryEnd) => void;
}

interface Carry {
  ids: readonly FrameId[];
  press: Press;
  options: CarryOptions;
  hitTest: (x: number, y: number) => Element | null;
}

let carry: Carry | undefined;

/** The hand over the whole page while the pointer is captured for a drag (`html[data-drag]`, general.sass): a carry's, or a project row's. `null` puts it back. */
export function setDrag(value: 'over' | 'carry' | null): void {
  const { dataset } = document.documentElement;
  if (value === null) {
    delete dataset.drag;
  } else if (dataset.drag !== value) {
    // only a change is written: a move event per frame would otherwise invalidate the page's styles each time
    dataset.drag = value;
  }
}

/** Puts the page back to rest: no `data-drag`, no hovered target, no badge. */
function clearView(): void {
  setHovered(undefined);
  setDrag(null);
  view.value = null;
  carried.value = null;
}

/**
 * The pointer left the window with the button held: the shell takes the frames over as an OS drag of their files. The order
 * matters: `handed` is set and the press stopped first (its capture released: a `lostpointercapture` is a cancel for a carry
 * and must find none), then `startDrag`. A failed answer forgets the ids and tells the owner.
 */
function handOver(current: Carry): void {
  const bridge = shellBridge();
  if (bridge === undefined) {
    return;
  }
  const serial = handedToShell(current.ids);
  carry = undefined;
  current.press.stop();
  clearView();
  // the OS drag owns the button: the release (and its click) comes long after, so the swallow waits for it
  swallowNextClick(true);
  current.options.onEnd?.({ moved: true, dropped: false, onTarget: false });
  // a newer hand-over replaced the ids: the older one's end must not forget them
  const forgetOwn = (): void => {
    if (handOvers === serial) {
      forgetHanded();
    }
  };
  bridge
    .startDrag(current.ids)
    .then((answer) => {
      forgetOwn();
      if (!answer.ok) {
        current.options.onFail();
      }
    })
    .catch(() => {
      forgetOwn();
      current.options.onFail();
    });
}

/** Whether a point is outside the window: where a carry in the shell turns into the OS drag. */
function outside(x: number, y: number): boolean {
  return x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight;
}

function onMove(current: Carry, event: PointerEvent): void {
  const { clientX: x, clientY: y } = event;
  if (shellBridge() !== undefined && outside(x, y)) {
    handOver(current);
    return;
  }
  const target = targetAt(current.hitTest(x, y));
  setHovered(target);
  setDrag(target === undefined ? 'carry' : 'over');
  view.value = { count: current.ids.length, x, y };
  carried.value = current.ids;
  current.options.onMove?.({ x, y }, target !== undefined);
}

/** The press ended: whatever the end, the page is at rest; a release over a target drops the frames there. */
function onEnd(
  current: Carry,
  { how, moved, event }: { how: PressEnd; moved: boolean; event?: PointerEvent },
): void {
  if (carry === current) {
    carry = undefined;
  }
  const dropped = how === 'up' && moved;
  const target =
    dropped && event !== undefined
      ? targetAt(current.hitTest(event.clientX, event.clientY))
      : undefined;
  clearView();
  current.options.onEnd?.({ moved, dropped, onTarget: target !== undefined });
  const { grabbed } = current.options;
  if (grabbed === undefined) {
    target?.onFrames([...current.ids]);
  } else {
    target?.onFrames([...current.ids], grabbed);
  }
}

/**
 * A mouse press on a frame may become a carry: the frames follow the pointer inside the window,
 * the cursor is the closed hand (`html[data-drag='carry']`), the open one over a registered {@link DropTarget} that takes
 * frames (`'over'`), and the badge follows the pointer. Call it from `pointerdown` with the ids to carry. It does nothing for
 * a pen or a finger (they keep the long press), for another button than the left one, or for a press that starts on a
 * `button`, link, field or `[data-no-carry]`.

 * The press itself is `trackPress` (the slop, the capture, Esc and a right click cancel, the click after a drag is eaten).
 * Release over a target calls its `onFrames` once; the other ends drop nothing. `onMove` and `onEnd` let the owner of the
 * carry follow it (the gallery's reorder). In the Electron shell a pointer that
 * leaves the window ends the carry and hands the frames to `bridge.startDrag` (the OS drag of their files into Photoshop or
 * Explorer; its answer «not ok» calls `onFail`); in a browser the carry goes on outside and a release there drops nothing.
 * Answers whether a carry began (the press qualified).
 */
export function startCarry(
  event: PointerEvent,
  ids: readonly FrameId[],
  options: CarryOptions,
): boolean {
  if (event.pointerType !== 'mouse' || event.button !== 0 || ids.length === 0) {
    return false;
  }
  const origin = event.target;
  if (
    origin instanceof Element &&
    origin.closest('button, a, input, textarea, select, [data-no-carry]') !== null
  ) {
    return false;
  }
  // a carry still out ends as a cancel (its owner puts its state back)
  const previous = carry;
  if (previous !== undefined) {
    previous.press.cancel();
  }
  const current: Carry = {
    ids: [...ids],
    options,
    hitTest: options.hitTest ?? ((x, y) => document.elementFromPoint(x, y)),
    press: trackPress(event, {
      ...(options.captureEl === undefined ? {} : { captureEl: options.captureEl }),
      onMove: (next) => {
        onMove(current, next);
      },
      onEnd: (end) => {
        onEnd(current, end);
      },
    }),
  };
  carry = current;
  return true;
}
