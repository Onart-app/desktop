import { clamp } from '../../lib/index.ts';

import type { CircleStack } from './ref-circles.ts';

/**
 * The geometry of dragging a circle along its row. `slots` are the places of one stack of the row (the left edge of each, in
 * px, in the stack's order) and `from` the place of the dragged circle among them; the pointer has moved it `dx` px sideways.
 */

/** The place nearest to `x` (the dragged circle's left edge now): where it would land if let go. */
export function nearestSlot(slots: readonly number[], x: number): number {
  let best = 0;
  for (const [index, slot] of slots.entries()) {
    if (Math.abs(slot - x) < Math.abs((slots[best] ?? slot) - x)) {
      best = index;
    }
  }
  return best;
}

/**
 * How far each circle slides sideways to make room while the one at `from` hangs over place `to`: the ones it passes step into
 * the place it left, the dragged circle itself and the rest stay (0; the dragged one follows the pointer, not this).
 */
export function slideShifts(slots: readonly number[], from: number, to: number): number[] {
  return slots.map((slot, index) => {
    if (index === from) {
      return 0;
    }
    const passed = from < to ? index > from && index <= to : index >= to && index < from;
    if (!passed) {
      return 0;
    }
    return (slots[from < to ? index - 1 : index + 1] ?? slot) - slot;
  });
}

/**
 * The circle whose column the pointer at `x` is in: the last one whose left edge is at or before `x` (the first for a pointer left of
 * them all), `null` for no circles. The circle lifted above its neighbours covers part of the one before it; hit-testing by column
 * keeps the lift visual only, so a walk along the row meets every circle.
 */
export function columnAt(lefts: readonly number[], x: number): number | null {
  if (lefts.length === 0) {
    return null;
  }
  const after = lefts.findIndex((left) => left > x);
  return after === -1 ? lefts.length - 1 : Math.max(0, after - 1);
}

/** Where a dragged circle lands: the base (the base stack's one place), or place `at` in the references' stack (the number of other references before it). */
export type DropTarget = { stack: 'base' } | { stack: 'refs'; at: number };

/** What the row measured when a press began: the left edge of every circle drawn, its stack, and the circle's width. */
export interface DragGeometry {
  lefts: readonly number[];
  stacks: readonly CircleStack[];
  size: number;
  /** How far the pressed circle may go left before it leaves the box that clips the row (its outline kept in); unset: no limit is known. */
  room?: number | undefined;
}

/** What a drag shows and does at this pointer position (`planDrag`). */
export interface DragPlan {
  /** The dragged circle's sideways offset. */
  shift: number;
  /** The circle's centre has crossed the references' left edge while the base may be aimed at: it wears the base's outline and nothing else moves. */
  aim: boolean;
  /** Where a drop here lands; null: nothing changes. */
  target: DropTarget | null;
  /** The slide of every circle drawn (by drawn index): the references make room while one of them is reordered. */
  shifts: number[];
}

/** The places of the references' stack: the drawn index of each of its circles and the left edge of each. */
interface RefsLine {
  at: number[];
  lefts: number[];
}

/** The pointer's pull on a circle: the one drawn at `held` moved `dx` px, and whether it may aim at the base. */
interface Pull {
  held: number;
  dx: number;
  aimable: boolean;
}

/** The slide of the references from place `at` on, each one place right (a stack of one has no step to read: the 60 px circles overlapping by 20). */
function makeRoom(geo: DragGeometry, line: RefsLine, at: number): number[] {
  const shifts = geo.lefts.map(() => 0);
  const [first = 0, second] = line.lefts;
  const step = second === undefined ? (geo.size * 2) / 3 : second - first;
  for (const [place, left] of line.lefts.entries()) {
    if (place >= at) {
      shifts[line.at[place] ?? place] = (line.lefts[place + 1] ?? left + step) - left;
    }
  }
  return shifts;
}

/**
 * The base let go: right only, and over the references' stack it lands at the place its centre is over; the references from that place on
 * slide one place right to make room for it, as a reorder's neighbours do.
 */
function planBase(geo: DragGeometry, line: RefsLine, { held, dx }: Pull): DragPlan {
  const start = geo.lefts[held] ?? 0;
  const half = geo.size / 2;
  const shift = clamp(dx, 0, (line.lefts.at(-1) ?? 0) + half - start);
  const centre = start + shift + half;
  const at = line.lefts.filter((left) => left + half < centre).length;
  if (centre < (line.lefts[0] ?? 0)) {
    return { shift, aim: false, target: null, shifts: geo.lefts.map(() => 0) };
  }
  return { shift, aim: false, target: { stack: 'refs', at }, shifts: makeRoom(geo, line, at) };
}

/**
 * How far left a reference at `start` may be pulled, relative to its place: `reach` is what the row allows (with `aimable`, over the base stack or, with none
 * drawn, half a circle past the references'), `low` that or less, where the box clipping the row ends.
 */
function leftLimit(geo: DragGeometry, line: RefsLine, start: number, aimable: boolean) {
  const first = line.lefts[0] ?? 0;
  const baseLeft = geo.stacks.includes('base') ? (geo.lefts[0] ?? first) : first - geo.size / 2 - 1;
  const reach = (aimable ? Math.min(baseLeft, first) : first) - start;
  return { reach, low: Math.max(reach, -(geo.room ?? Number.POSITIVE_INFINITY)) };
}

/** A reference let go: it moves along the references (the others slide), or, with `aimable`, aims at the base once its centre is left of the stack. */
function planRef(geo: DragGeometry, line: RefsLine, { held, dx, aimable }: Pull): DragPlan {
  const start = geo.lefts[held] ?? 0;
  const first = line.lefts[0] ?? 0;
  const { reach, low } = leftLimit(geo, line, start, aimable);
  const shift = clamp(dx, low, (line.lefts.at(-1) ?? 0) - start);
  const shifts = geo.lefts.map(() => 0);
  // aimed: the centre is left of the stack, or the circle has gone as far left as the box lets it and that is past its own place
  const atEdge = low > reach && shift <= low && low < first - start;
  if (aimable && (start + shift + geo.size / 2 < first || atEdge)) {
    return { shift, aim: true, target: { stack: 'base' }, shifts };
  }
  const place = line.at.indexOf(held);
  const to = nearestSlot(line.lefts, start + shift);
  for (const [at, slide] of slideShifts(line.lefts, place, to).entries()) {
    shifts[line.at[at] ?? at] = slide;
  }
  return { shift, aim: false, target: to === place ? null : { stack: 'refs', at: to }, shifts };
}

/**
 * The plan of dragging circle `held` (a drawn index) `dx` px: the base stack and the references' stack are two lines that never mix their slots.
 * - A reference moves along the references' stack, the others sliding into the room it leaves. With `aimable` (the model edits from a base) it
 *   may go on, left over the base stack (or, with none drawn, half a circle past the stack's edge, never beyond the box that clips the row, `room`): once
 *   its centre crosses the references' left edge (or it stands at that box's edge, past its own place) it aims at the base (`aim`, `target: base`) and nothing else moves.
 * - The base moves right only: once its centre is over the references' stack it lands there, at the place its centre is over (`target.at`).
 * - The mask and any circle that is not draggable are never held: the host does not press them.
 */
export function planDrag(geo: DragGeometry, held: number, dx: number, aimable: boolean): DragPlan {
  const at = geo.stacks.flatMap((stack, index) => (stack === 'refs' ? [index] : []));
  const line: RefsLine = { at, lefts: at.map((index) => geo.lefts[index] ?? 0) };
  if (geo.lefts[held] === undefined || line.at.length === 0) {
    return { shift: 0, aim: false, target: null, shifts: geo.lefts.map(() => 0) };
  }
  const pull = { held, dx, aimable };
  return geo.stacks[held] === 'base' ? planBase(geo, line, pull) : planRef(geo, line, pull);
}
