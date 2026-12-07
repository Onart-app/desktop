import { planRows } from './row-plan.ts';

import type { Board, BoardFrame, BoardNote, BoardPoint, BoardSection } from './board.ts';
import type { CardId, FrameId, NoteId, ProjectId } from './ids.ts';

/** The width the frames of a section are cut into rows at (the rows' content, inside the padding), in world units. */
export const BOARD_SECTION_WIDTH = 2000;
/** The height a row of a section aims at, and the height a moved frame stands at. */
export const BOARD_ROW_HEIGHT = 240;
/** The space between frames. */
export const BOARD_GAP = 8;
/** The space between a section's box and what it holds. */
export const BOARD_PADDING = 40;
/** The space between two sections that stand in the row. */
export const BOARD_SECTION_GAP = 400;
/** The width of a note that stores none. */
export const BOARD_NOTE_WIDTH = 480;
/** The size of a note's letters. */
export const BOARD_NOTE_FONT = 24;
/** A letter's average width in {@link BOARD_NOTE_FONT}s: how a note's text is wrapped to guess its height without a browser. */
export const BOARD_NOTE_CHAR = 0.55;
/** A note's line height in {@link BOARD_NOTE_FONT}s. */
export const BOARD_NOTE_LINE = 1.3;
/** The height of the box an empty section keeps. */
export const BOARD_EMPTY_HEIGHT = 240;

/** A rectangle of the board, in world units. */
export interface BoardBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A section as laid out: its anchor (where its frames' and notes' places are relative to), its box and its title. */
export interface LaidSection {
  projectId: ProjectId;
  title: string;
  at: BoardPoint;
  box: BoardBox;
}

/** A frame as laid out, in the order it is drawn (the flow first, then the moved ones, later puts on top). */
export interface LaidFrame {
  id: FrameId;
  cardId: CardId;
  projectId: ProjectId;
  box: BoardBox;
  moved: boolean;
}

/** A note as laid out; `projectId` is its section. */
export interface LaidNote {
  id: NoteId;
  projectId?: ProjectId;
  box: BoardBox;
}

/** The result of {@link layoutBoard}. */
export interface BoardLayout {
  sections: LaidSection[];
  frames: LaidFrame[];
  notes: LaidNote[];
}

/** What {@link layoutBoard} reads of a board: its sections with their frames and its notes. */
export type BoardLayoutInput = Pick<Board, 'sections' | 'notes'>;

/** A moved frame with the order it was put in. */
interface Moved {
  seq: number;
  frame: LaidFrame;
}

/** A section laid out around its own anchor `(0, 0)`: the flow, the moved frames, the notes, and the box around them. */
interface Local {
  flow: LaidFrame[];
  moved: Moved[];
  notes: LaidNote[];
  box: BoardBox;
}

/** The smallest box that covers `boxes`; undefined for none. */
const boundsOf = (boxes: readonly BoardBox[]): BoardBox | undefined => {
  if (boxes.length === 0) {
    return undefined;
  }
  const x0 = boxes.reduce((least, box) => Math.min(least, box.x), Infinity);
  const y0 = boxes.reduce((least, box) => Math.min(least, box.y), Infinity);
  const x1 = boxes.reduce((most, box) => Math.max(most, box.x + box.w), -Infinity);
  const y1 = boxes.reduce((most, box) => Math.max(most, box.y + box.h), -Infinity);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

const aspectOfFrame = (frame: BoardFrame): number => frame.w / frame.h;

/** The lines a paragraph takes at `perLine` letters: wrapped at word ends, a longer word broken. */
const paragraphLines = (paragraph: string, perLine: number): number => {
  let lines = 1;
  let used = 0;
  for (const word of paragraph.split(/\s+/).filter(Boolean)) {
    let rest = word.length;
    if (used > 0 && used + 1 + rest <= perLine) {
      used += 1 + rest;
      continue;
    }
    lines += used > 0 ? 1 : 0;
    while (rest > perLine) {
      lines += 1;
      rest -= perLine;
    }
    used = rest;
  }
  return lines;
};

const linesOf = (text: string, perLine: number): number =>
  text.split('\n').reduce((lines, paragraph) => lines + paragraphLines(paragraph, perLine), 0);

/** The box of a note whose place is `(x, y)` in the space it is drawn in: its text wrapped at its width. */
const noteBox = (note: BoardNote, origin: BoardPoint): BoardBox => {
  const w = note.width ?? BOARD_NOTE_WIDTH;
  const perLine = Math.max(1, Math.floor(w / (BOARD_NOTE_FONT * BOARD_NOTE_CHAR)));
  return {
    x: origin.x + note.x,
    y: origin.y + note.y,
    w,
    h: linesOf(note.text, perLine) * BOARD_NOTE_FONT * BOARD_NOTE_LINE,
  };
};

/** The never-moved frames of a section cut into justified rows from `(BOARD_PADDING, BOARD_PADDING)`. */
const flowOf = (section: BoardSection): LaidFrame[] => {
  const tiles = section.frames
    .filter((frame) => frame.at === undefined)
    .map((frame) => ({ frame, aspect: aspectOfFrame(frame) }));
  const rows = planRows(tiles, {
    width: BOARD_SECTION_WIDTH,
    rowHeight: BOARD_ROW_HEIGHT,
    gap: BOARD_GAP,
  });
  let y = BOARD_PADDING;
  return rows.flatMap((row) => {
    let x = BOARD_PADDING;
    const placed = row.tiles.map(({ frame, aspect }) => {
      const box = { x, y, w: aspect * row.height, h: row.height };
      x += box.w + BOARD_GAP;
      return laid(section, frame, box, false);
    });
    y += row.height + BOARD_GAP;
    return placed;
  });
};

const laid = (
  section: BoardSection,
  frame: BoardFrame,
  box: BoardBox,
  moved: boolean,
): LaidFrame => ({
  id: frame.id,
  cardId: frame.cardId ?? frame.id,
  projectId: section.projectId,
  box,
  moved,
});

/** The moved frames of a section at their stored places, relative to its anchor. */
const movedOf = (section: BoardSection): Moved[] =>
  section.frames.flatMap((frame) =>
    frame.at === undefined
      ? []
      : [
          {
            seq: frame.at.seq,
            frame: laid(
              section,
              frame,
              {
                x: frame.at.x,
                y: frame.at.y,
                w: aspectOfFrame(frame) * BOARD_ROW_HEIGHT,
                h: BOARD_ROW_HEIGHT,
              },
              true,
            ),
          },
        ],
  );

/** One section around its own anchor: its box covers the flow, the moved frames and the notes, plus the padding. */
const localOf = (section: BoardSection, notes: readonly BoardNote[]): Local => {
  const flow = flowOf(section);
  const moved = movedOf(section);
  const laidNotes = notes.map((note) => ({
    id: note.id,
    projectId: section.projectId,
    box: noteBox(note, { x: 0, y: 0 }),
  }));
  const content = boundsOf(
    [...flow, ...moved.map((one) => one.frame), ...laidNotes].map((one) => one.box),
  );
  const box = content
    ? {
        x: content.x - BOARD_PADDING,
        y: content.y - BOARD_PADDING,
        w: content.w + 2 * BOARD_PADDING,
        h: content.h + 2 * BOARD_PADDING,
      }
    : { x: 0, y: 0, w: BOARD_SECTION_WIDTH, h: BOARD_EMPTY_HEIGHT };
  return { flow, moved, notes: laidNotes, box };
};

const shifted = (box: BoardBox, by: BoardPoint): BoardBox => ({
  ...box,
  x: box.x + by.x,
  y: box.y + by.y,
});

/**
 * The one layout of a board, shared by whoever draws it and whoever answers about it (pure, browser-safe). A section's frames are
 * cut by `planRows` into justified rows at {@link BOARD_SECTION_WIDTH} in their given (the gallery's) order; a moved frame leaves
 * the flow and stands at its stored place, relative to its section's anchor, and the rows close up. The sections that were never
 * moved stand in one row from `(0, 0)`, {@link BOARD_SECTION_GAP} apart; a moved one stands at its stored anchor and leaves the row.
 * A section's box covers what it holds plus {@link BOARD_PADDING}; an empty one is {@link BOARD_SECTION_WIDTH} by
 * {@link BOARD_EMPTY_HEIGHT}. A note whose section is not on the board stands on the board at its place. `frames` come in the
 * order they are drawn: the flow of every section, then the moved frames, the later put on top.
 */
export function layoutBoard(input: BoardLayoutInput): BoardLayout {
  const known = new Set(input.sections.map((section) => section.projectId));
  const notesOf = (projectId: ProjectId): BoardNote[] =>
    input.notes.filter((note) => note.projectId === projectId);
  let cursor = 0;
  const parts = input.sections.map((section) => {
    const local = localOf(section, notesOf(section.projectId));
    const at = section.at ?? { x: cursor - local.box.x, y: -local.box.y };
    if (section.at === undefined) {
      cursor += local.box.w + BOARD_SECTION_GAP;
    }
    return { section, local, at };
  });
  const sections = parts.map(({ section, local, at }) => ({
    projectId: section.projectId,
    title: section.name,
    at,
    box: shifted(local.box, at),
  }));
  const flow = parts.flatMap(({ local, at }) =>
    local.flow.map((one) => ({ ...one, box: shifted(one.box, at) })),
  );
  const moved = parts
    .flatMap(({ local, at }) =>
      local.moved.map(({ seq, frame }) => ({
        seq,
        frame: { ...frame, box: shifted(frame.box, at) },
      })),
    )
    .toSorted((a, b) => a.seq - b.seq)
    .map((one) => one.frame);
  const inSections = parts.flatMap(({ local, at }) =>
    local.notes.map((one) => ({ ...one, box: shifted(one.box, at) })),
  );
  const onBoard = input.notes
    .filter((note) => note.projectId === undefined || !known.has(note.projectId))
    .map((note) => ({ id: note.id, box: noteBox(note, { x: 0, y: 0 }) }));
  return { sections, frames: [...flow, ...moved], notes: [...inSections, ...onBoard] };
}
