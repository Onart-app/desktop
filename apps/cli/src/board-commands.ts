import {
  BoardNoteSchema,
  BoardPlacedSchema,
  BoardSchema,
  BoardUnplacedSchema,
  FrameIdSchema,
  layoutBoard,
  NoteIdSchema,
} from '@onart/contracts';
import { z } from 'zod';

import { needsYes } from './confirm.ts';
import { overview, pair, sectionLaid, sectionOf, sectionView, whole } from './board-view.ts';
import { CliAbort, invalidInput, isFailure, notFound } from './failure.ts';
import { ask, askChange, succeed } from './studio-call.ts';
import { findWorkspace, studioWorkspaces } from './workspace-commands.ts';

import type { YesFlags } from './confirm.ts';
import type { CliFailure } from './failure.ts';
import type { CliOutcome, StudioContext } from './studio-call.ts';
import type {
  Board,
  BoardFrame,
  BoardLayout,
  BoardPlaceItem,
  BoardPoint,
  BoardSection,
  NoteId,
} from '@onart/contracts';

/** The options of `onart board`, `board place`, `board note add` and `board reset` that name a place on the board. */
export interface BoardFlags extends YesFlags {
  /** `--workspace <name>`: the workspace whose board it is (default: the one the thing is on, else the first). */
  readonly workspace?: string | undefined;
  /** `--section <name>`: a section (a collection of the workspace), by name or `prj_…`. */
  readonly section?: string | undefined;
  /** `--at x,y`: a place in board coordinates (the top-left of the thing). */
  readonly at?: string | undefined;
  /** `--width n`: a note's width. */
  readonly width?: number | undefined;
  /** The global `--full`: every frame of a section, whole notes. */
  readonly full?: boolean | undefined;
}

/**
 * The board of the workspace named, else of the first workspace.
 * @throws {CliAbort} `NOT_FOUND` for an unknown workspace or none.
 */
async function workspaceOf(ctx: StudioContext, name: string | undefined) {
  if (name !== undefined) {
    return findWorkspace(ctx, name);
  }
  const [first] = await studioWorkspaces(ctx);
  if (first === undefined) {
    throw new CliAbort(notFound('The studio has no workspace'));
  }
  return first;
}

const boardOf = (ctx: StudioContext, workspaceId: Board['workspaceId']): Promise<Board> =>
  ask(ctx, 'board.get', BoardSchema, (client, options) =>
    client.board.get({ workspaceId }, options),
  );

/**
 * The board that holds what `holds` finds: the named workspace's, or the first board of any workspace that has it.
 * @throws {CliAbort} `NOT_FOUND` naming `what` when no board has it.
 */
async function boardHolding(
  ctx: StudioContext,
  workspace: string | undefined,
  holds: (board: Board) => boolean,
  what: string,
): Promise<Board> {
  const workspaces =
    workspace === undefined ? await studioWorkspaces(ctx) : [await workspaceOf(ctx, workspace)];
  for (const one of workspaces) {
    const board = await boardOf(ctx, one.id);
    if (holds(board)) {
      return board;
    }
  }
  throw new CliAbort(notFound(`No ${what} on a board`, { ref: what }));
}

const COORDINATE = z
  .string()
  .regex(/^-?\d+(\.\d+)?$/)
  .transform(Number);

/** A place `x,y` of a command line (two numbers), or the failure it is. */
function pointOf(at: string | undefined): BoardPoint | CliFailure {
  const parsed = z
    .tuple([COORDINATE, COORDINATE])
    .safeParse((at ?? '').split(',').map((one) => one.trim()));
  return parsed.success
    ? { x: parsed.data[0], y: parsed.data[1] }
    : invalidInput('--at takes a place as x,y in board units, like --at 120,-40');
}

/**
 * `onart board [--workspace <name>] [--section <name>] [--full]` (`board.get`): the workspace's board in a few hundred bytes: its
 * sections `{ name, at, size, frames, moved }` (`at` the top-left of the box, in board units) and its notes `{ id, at, text }`; with
 * `--section` that section's frames `{ id, box: "x,y,w,h", vote, star }` (the first {@link FRAMES_SHOWN}, all with `--full`).
 */
export async function boardCommand(ctx: StudioContext, flags: BoardFlags): Promise<CliOutcome> {
  const workspace = await workspaceOf(ctx, flags.workspace);
  const board = await boardOf(ctx, workspace.id);
  const full = flags.full === true;
  return succeed(
    flags.section === undefined
      ? overview(board, workspace.name, full)
      : sectionView(board, flags.section, full),
    `board of ${workspace.name}`,
  );
}

interface FrameRef {
  frame: BoardFrame;
  section: BoardSection;
}

const frameRefIn = (board: Board, ref: string): FrameRef | undefined => {
  for (const section of board.sections) {
    const frame = section.frames.find((one) => one.id === ref || one.cardId === ref);
    if (frame !== undefined) {
      return { frame, section };
    }
  }
  return undefined;
};

/** A section and the layout it was found in: what a place is made relative to. */
interface Target {
  section: BoardSection;
  laid: BoardLayout;
}

/** The place relative to the anchor of the target section (no target: the board's own, absolute). */
const relative = (point: BoardPoint, target: Target | undefined): BoardPoint => {
  if (target === undefined) {
    return point;
  }
  const { at } = sectionLaid(target.laid, target.section);
  return { x: point.x - at.x, y: point.y - at.y };
};

/** The section `ref` names on the workspace's board, when one is named. */
async function targetIn(
  ctx: StudioContext,
  workspaceId: Board['workspaceId'],
  ref: string | undefined,
): Promise<Target | undefined> {
  if (ref === undefined) {
    return undefined;
  }
  const board = await boardOf(ctx, workspaceId);
  return { section: sectionOf(board, ref), laid: layoutBoard(board) };
}

/** `board place <frame>`: the frame's own section keeps it, `--section` moves it into another. */
function frameItem(
  board: Board,
  ref: string,
  flags: BoardFlags,
  point: BoardPoint,
): BoardPlaceItem {
  const held = frameRefIn(board, ref);
  if (held === undefined) {
    throw new CliAbort(notFound(`No frame ${ref} on the board (it shows a card's main)`, { ref }));
  }
  const laid = layoutBoard(board);
  const section = flags.section === undefined ? held.section : sectionOf(board, flags.section);
  const { x, y } = relative(point, { section, laid });
  return {
    kind: 'frame',
    id: held.frame.id,
    x,
    y,
    ...(section === held.section ? {} : { projectId: section.projectId }),
  };
}

/** `board place <section name>`: `--at` is the top-left of the section's box; the stored place is its anchor. */
function sectionItem(board: Board, ref: string, point: BoardPoint): BoardPlaceItem {
  const section = sectionOf(board, ref);
  const { at, box } = sectionLaid(layoutBoard(board), section);
  return {
    kind: 'section',
    id: section.projectId,
    x: point.x - (box.x - at.x),
    y: point.y - (box.y - at.y),
  };
}

/** `board place <note id>`: a note stays in its section unless `--section` names another. */
function noteItem(board: Board, ref: string, flags: BoardFlags, point: BoardPoint): BoardPlaceItem {
  const note = board.notes.find((one) => one.id === ref);
  if (note === undefined) {
    throw new CliAbort(notFound(`No note ${ref}`, { ref }));
  }
  const section =
    flags.section === undefined
      ? board.sections.find((one) => one.projectId === note.projectId)
      : sectionOf(board, flags.section);
  const { x, y } = relative(point, section && { section, laid: layoutBoard(board) });
  return {
    kind: 'note',
    id: note.id,
    x,
    y,
    ...(flags.section === undefined || section === undefined
      ? {}
      : { projectId: section.projectId }),
  };
}

/** What a `board place` ref names and the board that holds it. */
async function placeItemOf(
  ctx: StudioContext,
  ref: string,
  flags: BoardFlags,
  point: BoardPoint,
): Promise<BoardPlaceItem> {
  if (FrameIdSchema.safeParse(ref).success) {
    const board = await boardHolding(
      ctx,
      flags.workspace,
      (one) => frameRefIn(one, ref) !== undefined,
      `frame ${ref}`,
    );
    return frameItem(board, ref, flags, point);
  }
  if (NoteIdSchema.safeParse(ref).success) {
    const board = await boardHolding(
      ctx,
      flags.workspace,
      (one) => one.notes.some((note) => note.id === ref),
      `note ${ref}`,
    );
    return noteItem(board, ref, flags, point);
  }
  if (flags.section !== undefined) {
    throw new CliAbort(invalidInput('--section goes with a frame or a note, not a section'));
  }
  const board = await boardOf(ctx, (await workspaceOf(ctx, flags.workspace)).id);
  return sectionItem(board, ref, point);
}

/**
 * `onart board place <frm_…|section name|nte_…> --at x,y [--section <name>]` (`board.place`): puts a frame, a section (by its box's
 * top-left) or a note at a place in board coordinates; `--section` moves a frame into another section (as the gallery's move does,
 * refusals included) or a note into it. The answer says where it stands now.
 */
export async function boardPlaceCommand(
  ctx: StudioContext,
  ref: string,
  flags: BoardFlags,
): Promise<CliOutcome> {
  const point = pointOf(flags.at);
  if (isFailure(point)) {
    return point;
  }
  const item = await placeItemOf(ctx, ref, flags, point);
  const placed = await askChange(ctx, 'board.place', BoardPlacedSchema, (client, options) =>
    client.board.place({ items: [item] }, options),
  );
  const [was] = placed.items;
  return succeed(
    {
      placed: ref,
      at: pair(point.x, point.y),
      ...(flags.section === undefined ? {} : { section: flags.section }),
      ...(item.kind === 'frame' && item.projectId !== undefined && { moved: true }),
      ...(was?.was === null || was === undefined ? {} : { wasAt: pair(was.was.x, was.was.y) }),
    },
    `${ref} is at ${String(whole(point.x))},${String(whole(point.y))}`,
  );
}

/**
 * `onart board note add "<text>" --at x,y [--section <name>] [--width n]` (`board.note.add`): a note at a place in board coordinates,
 * in a section when `--section` names one (it then moves with it). The answer is the note's id and place.
 */
export async function boardNoteAddCommand(
  ctx: StudioContext,
  text: string,
  flags: BoardFlags,
): Promise<CliOutcome> {
  const point = pointOf(flags.at);
  if (isFailure(point)) {
    return point;
  }
  const workspace = await workspaceOf(ctx, flags.workspace);
  const target = await targetIn(ctx, workspace.id, flags.section);
  const { x, y } = relative(point, target);
  const note = await askChange(ctx, 'board.note.add', BoardNoteSchema, (client, options) =>
    client.board.note.add(
      {
        workspaceId: workspace.id,
        text,
        x,
        y,
        ...(flags.width === undefined ? {} : { width: flags.width }),
        ...(target === undefined ? {} : { projectId: target.section.projectId }),
      },
      options,
    ),
  );
  return succeed(
    { id: note.id, at: pair(point.x, point.y), ...(target && { section: target.section.name }) },
    `note ${note.id}`,
  );
}

/** A note id of a command line, or the failure it is. */
const noteIdOf = (id: string): NoteId | CliFailure => {
  const checked = NoteIdSchema.safeParse(id);
  return checked.success
    ? checked.data
    : invalidInput(`"${id}" is no note id (nte_…); \`onart board\` lists them`);
};

/** An edit (with a `text`) or the deletion (without) of the note `id`. */
async function changeNote(
  ctx: StudioContext,
  id: string,
  text: string | undefined,
): Promise<CliOutcome> {
  const checked = noteIdOf(id);
  if (isFailure(checked)) {
    return checked;
  }
  const edit = text !== undefined;
  const note = await askChange(
    ctx,
    edit ? 'board.note.edit' : 'board.note.delete',
    BoardNoteSchema,
    (client, options) =>
      edit
        ? client.board.note.edit({ id: checked, text }, options)
        : client.board.note.delete({ id: checked }, options),
  );
  return succeed(
    { id: note.id, ...(edit ? { edited: true } : { deleted: true }) },
    `note ${note.id} ${edit ? 'edited' : 'deleted'}`,
  );
}

/** `onart board note edit <id> "<text>"` (`board.note.edit`): the note's new text. */
export const boardNoteEditCommand = (
  ctx: StudioContext,
  id: string,
  text: string,
): Promise<CliOutcome> => changeNote(ctx, id, text);

/** `onart board note rm <id>` (`board.note.delete`). */
export const boardNoteRemoveCommand = (ctx: StudioContext, id: string): Promise<CliOutcome> =>
  changeNote(ctx, id, undefined);

/**
 * `onart board reset [--section <name>] [--workspace <name>] --yes` (`board.unplace`): «Розкласти заново»: the board's moved frames
 * and sections (or one section's) flow again. His places are lost, so it takes the user's word.
 */
export async function boardResetCommand(
  ctx: StudioContext,
  flags: BoardFlags,
): Promise<CliOutcome> {
  const refusal = needsYes(flags, 'Resetting the places of a board');
  if (refusal !== undefined) {
    return refusal;
  }
  const workspace = await workspaceOf(ctx, flags.workspace);
  const target = await targetIn(ctx, workspace.id, flags.section);
  const dropped = await askChange(ctx, 'board.unplace', BoardUnplacedSchema, (client, options) =>
    client.board.unplace(
      { workspaceId: workspace.id, ...(target && { projectId: target.section.projectId }) },
      options,
    ),
  );
  return succeed(
    {
      reset: { sections: dropped.sections.length, frames: dropped.frames.length },
      ...(target && { section: target.section.name }),
    },
    `${String(dropped.frames.length)} frame(s) flow again`,
  );
}

/**
 * The id of the section `ref` names (a name in any letter case, or `prj_…`) on the board of `workspace` (default: the first workspace).
 * @throws {CliAbort} `NOT_FOUND` naming the sections the board has.
 */
export async function boardSectionIdOf(
  ctx: StudioContext,
  ref: string,
  workspace: string | undefined,
): Promise<string> {
  const { id } = await workspaceOf(ctx, workspace);
  return sectionOf(await boardOf(ctx, id), ref).projectId;
}
