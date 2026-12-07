import { layoutBoard, ProjectIdSchema, sameName } from '@onart/contracts';

import { CliAbort, notFound } from './failure.ts';

import type {
  Board,
  BoardBox,
  BoardFrame,
  BoardLayout,
  BoardNote,
  BoardSection,
} from '@onart/contracts';

/** The frames `onart board --section` lists without `--full`. */
const FRAMES_SHOWN = 40;
/** The notes `onart board` lists without `--full`. */
const NOTES_SHOWN = 12;
/** The characters of a note's text the overview shows without `--full`. */
const NOTE_CLIP = 60;

/** A coordinate in whole units. */
export const whole = (value: number): number => Math.round(value);
/** A place as `[x, y]` in whole units. */
export const pair = (x: number, y: number): [number, number] => [whole(x), whole(y)];

/** A box as `x,y,w,h`, in whole units. */
const boxText = (box: BoardBox): string =>
  [box.x, box.y, box.w, box.h].map((one) => String(whole(one))).join(',');

/**
 * The section named by name (any letter case) or `prj_…`.
 * @throws {CliAbort} `NOT_FOUND` naming the sections the board has.
 */
export function sectionOf(board: Board, ref: string): BoardSection {
  const byId = ProjectIdSchema.safeParse(ref).success;
  const found = board.sections.find((one) =>
    byId ? one.projectId === ref : sameName(one.name, ref),
  );
  if (found === undefined) {
    throw new CliAbort(
      notFound(`No section "${ref}"; known: ${board.sections.map((one) => one.name).join(', ')}`, {
        section: ref,
      }),
    );
  }
  return found;
}

/** The laid-out section of a board's section. @throws {CliAbort} `NOT_FOUND` when the layout has none. */
export const sectionLaid = (laid: BoardLayout, section: BoardSection) => {
  const found = laid.sections.find((one) => one.projectId === section.projectId);
  if (found === undefined) {
    throw new CliAbort(notFound(`Section ${section.name} is not on the board`));
  }
  return found;
};

/** The short line of a section for the overview: its top-left, size, frames and how many of them were moved. */
const sectionLine = (board: BoardSection, laid: BoardLayout) => {
  const box = sectionLaid(laid, board).box;
  return {
    name: board.name,
    at: pair(box.x, box.y),
    size: pair(box.w, box.h),
    frames: board.frames.length,
    moved: board.frames.filter((frame) => frame.at !== undefined).length,
  };
};

const noteLine = (note: BoardNote, laid: BoardLayout, full: boolean) => {
  const box = laid.notes.find((one) => one.id === note.id)?.box;
  const text =
    full || note.text.length <= NOTE_CLIP ? note.text : `${note.text.slice(0, NOTE_CLIP - 1)}…`;
  return { id: note.id, at: box === undefined ? pair(note.x, note.y) : pair(box.x, box.y), text };
};

/** A frame of a section for `--section`: its id, its box and its marks, as short as a line can be. */
const frameLine = (frame: BoardFrame, box: BoardBox | undefined) => ({
  id: frame.id,
  box: box === undefined ? undefined : boxText(box),
  vote: frame.vote,
  star: frame.favorite,
});

/** `--section`: one section's frames with their boxes and marks, the first {@link FRAMES_SHOWN} unless `full`. */
export function sectionView(board: Board, ref: string, full: boolean) {
  const section = sectionOf(board, ref);
  const laid = layoutBoard(board);
  const boxes = new Map(laid.frames.map((one) => [one.id, one.box]));
  const lines = section.frames.map((frame) => frameLine(frame, boxes.get(frame.id)));
  const shown = full ? lines : lines.slice(0, FRAMES_SHOWN);
  return {
    section: section.name,
    ...sectionLine(section, laid),
    frames: shown,
    ...(shown.length < lines.length && { more: lines.length - shown.length }),
  };
}

/** The board in a few hundred bytes: its sections and notes (the first {@link NOTES_SHOWN} unless `full`). */
export function overview(board: Board, workspace: string, full: boolean) {
  const laid = layoutBoard(board);
  const notes = board.notes.map((note) => noteLine(note, laid, full));
  const shown = full ? notes : notes.slice(0, NOTES_SHOWN);
  return {
    workspace,
    sections: board.sections.map((section) => sectionLine(section, laid)),
    notes: shown,
    ...(shown.length < notes.length && { moreNotes: notes.length - shown.length }),
  };
}
