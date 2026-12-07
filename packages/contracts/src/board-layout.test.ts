import { describe, expect, it } from 'vitest';

import {
  BOARD_EMPTY_HEIGHT,
  BOARD_NOTE_FONT,
  BOARD_NOTE_WIDTH,
  BOARD_PADDING,
  BOARD_ROW_HEIGHT,
  BOARD_SECTION_GAP,
  BOARD_SECTION_WIDTH,
  layoutBoard,
} from './board-layout.ts';

import type { BoardBox, BoardLayout } from './board-layout.ts';
import type { BoardFrame, BoardNote, BoardSection } from './board.ts';

const PROJECT_A = 'prj_aaaaaaaaaa';
const PROJECT_B = 'prj_bbbbbbbbbb';
const PROJECT_C = 'prj_cccccccccc';

const frame = (n: number, over: Partial<BoardFrame> = {}): BoardFrame => ({
  id: `frm_${String(n).padStart(10, '0')}`,
  w: 1024,
  h: 1024,
  ...over,
});

const section = (
  projectId: string,
  frames: BoardFrame[],
  over: Partial<BoardSection> = {},
): BoardSection => ({
  projectId: projectId as BoardSection['projectId'],
  name: projectId,
  frames,
  ...over,
});

const note = (n: number, text: string, over: Partial<BoardNote> = {}): BoardNote => ({
  id: `nte_${String(n).padStart(10, '0')}`,
  x: 0,
  y: 0,
  text,
  author: 'user',
  createdAt: '2026-11-14T10:00:00.000Z',
  updatedAt: '2026-11-14T10:00:00.000Z',
  ...over,
});

const squares = (count: number, from = 1): BoardFrame[] =>
  Array.from({ length: count }, (_, index) => frame(from + index));

/** The box of the frame `n` of a layout. */
const frameBox = (laid: BoardLayout, n: number): BoardBox => {
  const found = laid.frames.find((one) => one.id === frame(n).id);
  if (found === undefined) {
    throw new Error(`no frame ${String(n)}`);
  }
  return found.box;
};

const sectionBox = (laid: BoardLayout, projectId: string): BoardBox => {
  const found = laid.sections.find((one) => one.projectId === projectId);
  if (found === undefined) {
    throw new Error(`no section ${projectId}`);
  }
  return found.box;
};

const right = (box: BoardBox): number => box.x + box.w;

describe('layoutBoard', () => {
  it('flows a section into justified rows inside the padding, every frame in its own proportions', () => {
    const wide = frame(2, { w: 2048, h: 1024 });
    const laid = layoutBoard({
      sections: [section(PROJECT_A, [frame(1), wide, frame(3)])],
      notes: [],
    });
    const [first, second, third] = [1, 2, 3].map((n) => frameBox(laid, n));
    expect(laid.frames.every((one) => !one.moved)).toBe(true);
    expect(first).toMatchObject({ x: BOARD_PADDING, y: BOARD_PADDING });
    expect(second?.w).toBeCloseTo((second?.h ?? 0) * 2);
    expect(third?.y).toBe(BOARD_PADDING);
    // the row's tiles stand edge to edge with the gap between them
    expect((second?.x ?? 0) - right(first ?? { x: 0, y: 0, w: 0, h: 0 })).toBe(8);
  });

  it('cuts a long section into rows at the section width', () => {
    const laid = layoutBoard({ sections: [section(PROJECT_A, squares(40))], notes: [] });
    expect(new Set(laid.frames.map((one) => one.box.y)).size).toBeGreaterThan(1);
    expect(sectionBox(laid, PROJECT_A).w).toBeLessThanOrEqual(
      BOARD_SECTION_WIDTH + 2 * BOARD_PADDING + 1,
    );
    expect(Math.max(...laid.frames.map((one) => right(one.box)))).toBeLessThanOrEqual(
      BOARD_SECTION_WIDTH + BOARD_PADDING + 1,
    );
  });

  it('stands a moved frame at its stored place, above the flow, and closes the rows up', () => {
    const flowing = layoutBoard({ sections: [section(PROJECT_A, squares(3))], notes: [] });
    const moved = layoutBoard({
      sections: [
        section(PROJECT_A, [frame(1, { at: { x: 900, y: 700, seq: 1 } }), frame(2), frame(3)]),
      ],
      notes: [],
    });
    expect(moved.frames.map((one) => [one.id, one.moved])).toEqual([
      ['frm_0000000002', false],
      ['frm_0000000003', false],
      ['frm_0000000001', true],
    ]);
    // frame 2 took the first place of the flow
    expect(frameBox(moved, 2)).toEqual(frameBox(flowing, 1));
    expect(frameBox(moved, 3).x).toBeGreaterThan(frameBox(moved, 2).x);
    expect(frameBox(moved, 1)).toMatchObject({ x: 900, y: 700, h: BOARD_ROW_HEIGHT });
    // the box of the section covers the moved frame
    const box = sectionBox(moved, PROJECT_A);
    expect(right(box)).toBeGreaterThanOrEqual(900 + BOARD_ROW_HEIGHT);
    expect(box.y + box.h).toBeGreaterThanOrEqual(700 + BOARD_ROW_HEIGHT);
  });

  it('draws the later put of two moved frames on top, across sections', () => {
    const laid = layoutBoard({
      sections: [
        section(PROJECT_A, [frame(1, { at: { x: 0, y: 0, seq: 5 } })]),
        section(PROJECT_B, [frame(2, { at: { x: 0, y: 0, seq: 2 } })]),
      ],
      notes: [],
    });
    expect(laid.frames.map((one) => one.id)).toEqual(['frm_0000000002', 'frm_0000000001']);
  });

  it('stands the sections in one row from the origin, a gap apart, a moved one leaving the row', () => {
    const [a, b, c] = [
      section(PROJECT_A, squares(2)),
      section(PROJECT_B, squares(2, 10)),
      section(PROJECT_C, squares(2, 20)),
    ] as [BoardSection, BoardSection, BoardSection];
    const row = layoutBoard({ sections: [a, b, c], notes: [] });
    expect([PROJECT_A, PROJECT_B, PROJECT_C].map((id) => sectionBox(row, id).y)).toEqual([0, 0, 0]);
    expect(sectionBox(row, PROJECT_A).x).toBe(0);
    expect(sectionBox(row, PROJECT_B).x).toBe(sectionBox(row, PROJECT_A).w + BOARD_SECTION_GAP);
    expect(sectionBox(row, PROJECT_C).x).toBe(
      right(sectionBox(row, PROJECT_B)) + BOARD_SECTION_GAP,
    );

    const withMoved = layoutBoard({
      sections: [a, { ...b, at: { x: -500, y: 3000 } }, c],
      notes: [],
    });
    expect(sectionBox(withMoved, PROJECT_B)).toMatchObject({ x: -500, y: 3000 });
    // the third closed up under the second's old place
    expect(sectionBox(withMoved, PROJECT_C).x).toBe(sectionBox(row, PROJECT_B).x);
  });

  it('keeps an empty section as a box of the section width', () => {
    const laid = layoutBoard({ sections: [section(PROJECT_A, [])], notes: [] });
    expect(sectionBox(laid, PROJECT_A)).toEqual({
      x: 0,
      y: 0,
      w: BOARD_SECTION_WIDTH,
      h: BOARD_EMPTY_HEIGHT,
    });
  });

  it('wraps a note at its width and lets it move with its section', () => {
    const short = note(1, 'a line', { projectId: PROJECT_A, x: 100, y: 50 });
    const long = note(2, 'word '.repeat(80), { projectId: PROJECT_A, x: 100, y: 400, width: 240 });
    const one = layoutBoard({ sections: [section(PROJECT_A, squares(2))], notes: [short, long] });
    expect(one.notes[0]?.box).toMatchObject({ w: BOARD_NOTE_WIDTH, h: BOARD_NOTE_FONT * 1.3 });
    expect(one.notes[1]?.box.w).toBe(240);
    expect(one.notes[1]?.box.h).toBeGreaterThan(BOARD_NOTE_FONT * 1.3 * 10);
    const anchored = layoutBoard({
      sections: [section(PROJECT_A, squares(2), { at: { x: 1000, y: 2000 } })],
      notes: [short],
    });
    expect(anchored.notes[0]?.box).toMatchObject({ x: 1100, y: 2050 });
    // a note's box counts into its section's box
    expect(sectionBox(anchored, PROJECT_A).y).toBeLessThanOrEqual(2000);
  });

  it('puts a note of the board, or of a section that is not there, at its own place', () => {
    const board = layoutBoard({
      sections: [section(PROJECT_A, [])],
      notes: [
        note(1, 'free', { x: -300, y: 40 }),
        note(2, 'lost', { projectId: PROJECT_B, x: 5, y: 6 }),
      ],
    });
    expect(board.notes.map((one) => one.box)).toEqual([
      expect.objectContaining({ x: -300, y: 40 }),
      expect.objectContaining({ x: 5, y: 6 }),
    ]);
  });
});
