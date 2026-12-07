import { describe, expect, it } from 'vitest';

import { columnAt, nearestSlot, planDrag, slideShifts } from './ref-reorder.ts';

import type { DragGeometry } from './ref-reorder.ts';

// places 40 px apart, as the panel's 60 px circles overlapping by 20
const SLOTS = [0, 40, 80, 120];

describe('nearestSlot', () => {
  it('lands on the place nearest the circle, the ends included', () => {
    expect(nearestSlot(SLOTS, 19)).toBe(0);
    expect(nearestSlot(SLOTS, 61)).toBe(2);
    expect(nearestSlot(SLOTS, 400)).toBe(3);
  });
});

describe('slideShifts', () => {
  it('moves the circles a drag passes into the place it left, forward and back', () => {
    expect(slideShifts(SLOTS, 0, 2)).toEqual([0, -40, -40, 0]);
    expect(slideShifts(SLOTS, 3, 1)).toEqual([0, 40, 40, 0]);
  });

  it('moves nothing while the circle hangs over its own place', () => {
    expect(slideShifts(SLOTS, 2, 2)).toEqual([0, 0, 0, 0]);
  });
});

describe('columnAt', () => {
  it('names the circle whose column holds the pointer, the covered crescent of the one before a lifted circle included', () => {
    // circles 60 px wide, 27 apart: the crescent of circle 1 at x 27..53 is under circle 2's body once it is lifted
    const lefts = [0, 27, 54, 81];
    expect(columnAt(lefts, 30)).toBe(1);
    expect(columnAt(lefts, 53)).toBe(1);
    expect(columnAt(lefts, 54)).toBe(2);
    expect(columnAt(lefts, 500)).toBe(3);
    expect(columnAt(lefts, -5)).toBe(0);
    expect(columnAt([], 10)).toBeNull();
  });
});

// the base (0) and its mask (1) in the base stack, three references after a gap; circles 60 wide, a step of 40 in a stack
const GEO: DragGeometry = {
  lefts: [0, 40, 112, 152, 192],
  stacks: ['base', 'base', 'refs', 'refs', 'refs'],
  size: 60,
};

describe('planDrag', () => {
  it('moves a reference along the references and makes the others slide; the stacks never mix', () => {
    const plan = planDrag(GEO, 2, 80, false);
    expect(plan).toMatchObject({ shift: 80, aim: false, target: { stack: 'refs', at: 2 } });
    expect(plan.shifts).toEqual([0, 0, 0, -40, -40]);
    // without the aim it stays in its stack, however far it is pulled to the left
    expect(planDrag(GEO, 3, -500, false)).toMatchObject({
      shift: -40,
      target: { stack: 'refs', at: 0 },
    });
  });

  it('says nothing for a circle that stays where it is', () => {
    expect(planDrag(GEO, 3, 3, false).target).toBeNull();
  });

  it('aims at the base once the centre crosses the references’ left edge, and nothing else moves', () => {
    // 59 px left of the first reference: the centre is still 1 px inside the stack
    expect(planDrag(GEO, 3, -(152 - 112) - 29, true).aim).toBe(false);
    const plan = planDrag(GEO, 3, -(152 - 112) - 31, true);
    expect(plan).toMatchObject({ aim: true, target: { stack: 'base' } });
    expect(plan.shifts).toEqual([0, 0, 0, 0, 0]);
    // it may go as far as the base stack’s first place and no further
    expect(planDrag(GEO, 4, -900, true).shift).toBe(-192);
  });

  it('lets a reference aim at the base with no base stack drawn: half a circle past the stack’s edge', () => {
    const only: DragGeometry = { lefts: [10, 50, 90], stacks: ['refs', 'refs', 'refs'], size: 60 };
    expect(planDrag(only, 1, -900, true)).toMatchObject({ aim: true, shift: -71 });
    expect(planDrag(only, 1, -900, false).aim).toBe(false);
  });

  it('keeps an aimed circle inside the box that clips the row: it stops at the box’s edge and aims there', () => {
    const only: DragGeometry = { lefts: [10, 50, 90], stacks: ['refs', 'refs', 'refs'], size: 60 };
    // 60 px of room left of the second circle: the half circle past the stack (-71) does not fit, the edge does
    expect(planDrag({ ...only, room: 60 }, 1, -900, true)).toMatchObject({ aim: true, shift: -60 });
    // 40 px only reach the first place: nothing is aimed
    expect(planDrag({ ...only, room: 40 }, 1, -900, true)).toMatchObject({
      aim: false,
      shift: -40,
    });
    // a first circle pulled to the edge aims
    expect(planDrag({ ...only, room: 10 }, 0, -900, true)).toMatchObject({ aim: true, shift: -10 });
  });

  it('slides the references from the base’s landing place on one place right, so it makes room as a reorder does', () => {
    expect(planDrag(GEO, 0, 100, true).shifts).toEqual([0, 0, 40, 40, 40]);
    expect(planDrag(GEO, 0, 175, true).shifts).toEqual([0, 0, 0, 0, 40]);
    // short of the stack, or let go after the last: nothing makes room before, only past the end nothing slides
    expect(planDrag(GEO, 0, 60, true).shifts).toEqual([0, 0, 0, 0, 0]);
    expect(planDrag(GEO, 0, 900, true).shifts).toEqual([0, 0, 0, 0, 0]);
  });

  it('drops the base among the references at the place its centre is over, and not before it reaches them', () => {
    expect(planDrag(GEO, 0, 60, true).target).toBeNull();
    expect(planDrag(GEO, 0, 100, true).target).toEqual({ stack: 'refs', at: 0 });
    expect(planDrag(GEO, 0, 175, true).target).toEqual({ stack: 'refs', at: 2 });
    // pulled as far as it goes: after the last reference
    expect(planDrag(GEO, 0, 900, true).target).toEqual({ stack: 'refs', at: 3 });
    // it never goes left of its place
    expect(planDrag(GEO, 0, -50, true).shift).toBe(0);
  });
});
