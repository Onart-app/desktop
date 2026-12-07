/** The board use cases over the fakes: the frame actions of the move world, the memory board, the memory projects. */
import { layoutBoard, MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeMemoryBoard, makeMemoryWorkspaces, makeSequentialIds } from '../../testing/index.ts';
import { idOf } from '../../testing/frame-actions-world.ts';
import {
  A,
  B,
  SESSION,
  SESSION_WORKSPACE,
  T1,
  frameOf,
  setupMove,
} from '../../testing/move-world.ts';
import { makeAddBoardNote, makeDeleteBoardNote, makeEditBoardNote } from './board-notes.ts';
import { makePlaceBoard, makeUnplaceBoard } from './place-board.ts';
import { makeReleaseSectionNotes } from './release-notes.ts';
import { makeGetBoard } from './read-board.ts';

import type { Frame } from '@onart/contracts';

const inB = (n: number, over: Partial<Frame> = {}): Frame =>
  frameOf(n, T1, { projectId: B.id, ...over });

const world = (frames: Frame[], options: { inUse?: Frame['id'][] } = {}) => {
  const moves = setupMove(frames, options);
  const boards = makeMemoryBoard();
  const workspaces = makeMemoryWorkspaces([SESSION_WORKSPACE]);
  const deps = {
    boards,
    frames: moves.repo,
    projects: moves.projects,
    workspaces,
    moveFrames: moves.moveFrames,
    ids: makeSequentialIds(),
    clock: moves.clock,
    bus: moves.bus,
  };
  return {
    moves,
    boards,
    bus: moves.bus,
    get: makeGetBoard(deps),
    place: makePlaceBoard(deps),
    unplace: makeUnplaceBoard(deps),
    addNote: makeAddBoardNote(deps),
    editNote: makeEditBoardNote(deps),
    deleteNote: makeDeleteBoardNote(deps),
  };
};

const types = (w: ReturnType<typeof world>) => w.bus.events.map((event) => event.type);

describe('board.get', () => {
  it('lists a section per open project with its active cards compact, and what was put', async () => {
    const w = world([
      frameOf(1, T1, { vote: 'like', favorite: true }),
      frameOf(2, T1, { status: 'trashed' }),
      inB(3, { vote: 'dislike' }),
    ]);
    w.boards.cards.set(idOf(3), { x: 5, y: 6, seq: 1 });
    w.boards.sections.set(A.id, { x: 100, y: 200 });
    const board = await w.get({ workspaceId: MAIN_WORKSPACE_ID });
    const sectionOf = (id: string) => board.sections.find((one) => one.projectId === id);
    expect(sectionOf(A.id)).toMatchObject({
      at: { x: 100, y: 200 },
      frames: [{ id: idOf(1), w: 512, h: 640, vote: 'like', favorite: true }],
    });
    expect(sectionOf(B.id)?.frames).toEqual([
      { id: idOf(3), w: 512, h: 640, vote: 'dislike', at: { x: 5, y: 6, seq: 1 } },
    ]);
    expect(board.sections.some((one) => one.projectId === SESSION.id)).toBe(false);
  });

  it('shows a version as its card, and refuses the anonymous session', async () => {
    const w = world([frameOf(1, T1), frameOf(2, T1, { cardId: idOf(1), main: false })]);
    const board = await w.get({ workspaceId: MAIN_WORKSPACE_ID });
    expect(
      board.sections.find((one) => one.projectId === A.id)?.frames.map((one) => one.id),
    ).toEqual([idOf(1)]);
    await expect(w.get({ workspaceId: SESSION_WORKSPACE.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'anonymous' },
    });
  });
});

describe('board.place', () => {
  it('stores a frame, a section and a note, answers what each stood as, and announces the change', async () => {
    const w = world([frameOf(1, T1)]);
    const note = await w.addNote({ workspaceId: MAIN_WORKSPACE_ID, text: 'idea', x: 1, y: 2 });
    const placed = await w.place({
      items: [
        { kind: 'frame', id: idOf(1), x: 10, y: 20 },
        { kind: 'section', id: A.id, x: 300, y: 400 },
        { kind: 'note', id: note.id, x: 7, y: 8, projectId: A.id },
      ],
    });
    expect(placed.items).toEqual([
      { kind: 'frame', id: idOf(1), was: null, projectId: A.id },
      { kind: 'section', id: A.id, was: null },
      { kind: 'note', id: note.id, was: { x: 1, y: 2 }, projectId: null },
    ]);
    expect(w.boards.cards.get(idOf(1))).toMatchObject({ x: 10, y: 20 });
    expect(w.boards.sections.get(A.id)).toEqual({ x: 300, y: 400 });
    expect(w.boards.noteRows.get(note.id)?.note).toMatchObject({ x: 7, y: 8, projectId: A.id });
    expect(types(w).at(-1)).toBe('board.changed');
    const again = await w.place({ items: [{ kind: 'frame', id: idOf(1), x: 11, y: 21 }] });
    expect(again.items[0]?.was).toEqual({ x: 10, y: 20 });
  });

  it('moves a frame dropped on another section into that project first, with the move as stored', async () => {
    const w = world([frameOf(1, T1)]);
    const placed = await w.place({
      items: [{ kind: 'frame', id: idOf(1), x: 30, y: 40, projectId: B.id }],
    });
    expect(placed.items[0]).toMatchObject({ projectId: A.id, was: null });
    expect(w.moves.repo.findById(idOf(1))?.projectId).toBe(B.id);
    expect(w.boards.cards.get(idOf(1))).toMatchObject({ x: 30, y: 40 });
  });

  it('stores nothing when the move is refused', async () => {
    const w = world([frameOf(1, T1), frameOf(2, T1)], { inUse: [idOf(2)] });
    const eventsBefore = w.bus.events.length;
    await expect(
      w.place({
        items: [
          { kind: 'frame', id: idOf(1), x: 1, y: 1 },
          { kind: 'frame', id: idOf(2), x: 2, y: 2, projectId: B.id },
        ],
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'in-use' } });
    expect(w.boards.cards.size).toBe(0);
    expect(w.moves.repo.findById(idOf(2))?.projectId).toBe(A.id);
    expect(w.bus.events.length).toBe(eventsBefore);
  });

  it('refuses a frame in the trash, a project of another workspace and the session’s frame', async () => {
    const w = world([frameOf(1, T1, { status: 'trashed' }), frameOf(2, T1)]);
    await expect(
      w.place({ items: [{ kind: 'frame', id: idOf(1), x: 0, y: 0 }] }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      w.place({ items: [{ kind: 'section', id: SESSION.id, x: 0, y: 0 }] }),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'anonymous' } });
    expect(w.boards.cards.size + w.boards.sections.size).toBe(0);
  });
});

describe('board.unplace', () => {
  const placed = async () => {
    const w = world([frameOf(1, T1), frameOf(2, T1), inB(3)]);
    await w.place({
      items: [
        { kind: 'frame', id: idOf(1), x: 1, y: 1 },
        { kind: 'frame', id: idOf(2), x: 2, y: 2 },
        { kind: 'frame', id: idOf(3), x: 3, y: 3 },
        { kind: 'section', id: A.id, x: 9, y: 9 },
        { kind: 'section', id: B.id, x: 8, y: 8 },
      ],
    });
    return w;
  };

  it('drops one section’s places and answers them in the order they were put', async () => {
    const w = await placed();
    const dropped = await w.unplace({ workspaceId: MAIN_WORKSPACE_ID, projectId: A.id });
    expect(dropped.sections).toEqual([{ projectId: A.id, x: 9, y: 9 }]);
    expect(dropped.frames).toEqual([
      { id: idOf(1), projectId: A.id, x: 1, y: 1 },
      { id: idOf(2), projectId: A.id, x: 2, y: 2 },
    ]);
    expect([...w.boards.cards.keys()]).toEqual([idOf(3)]);
    expect([...w.boards.sections.keys()]).toEqual([B.id]);
  });

  it('drops the whole board, or only the things named, and says nothing when nothing was dropped', async () => {
    const w = await placed();
    await w.unplace({
      workspaceId: MAIN_WORKSPACE_ID,
      items: [{ kind: 'frame', id: idOf(2) }],
    });
    expect([...w.boards.cards.keys()].sort()).toEqual([idOf(1), idOf(3)]);
    await w.unplace({ workspaceId: MAIN_WORKSPACE_ID });
    expect(w.boards.cards.size + w.boards.sections.size).toBe(0);
    const count = w.bus.events.length;
    await w.unplace({ workspaceId: MAIN_WORKSPACE_ID });
    expect(w.bus.events.length).toBe(count);
  });
});

describe('board notes', () => {
  it('adds with its author, edits what is given, deletes and answers the note', async () => {
    const w = world([]);
    const note = await w.addNote({
      workspaceId: MAIN_WORKSPACE_ID,
      text: 'sketch',
      x: 1,
      y: 2,
      width: 300,
      projectId: A.id,
      author: 'agent:tester',
    });
    expect(note).toMatchObject({ author: 'agent:tester', projectId: A.id, width: 300 });
    const edited = await w.editNote({ id: note.id, text: 'final', width: null, projectId: null });
    expect(edited).toMatchObject({ text: 'final', author: 'agent:tester', x: 1 });
    expect(edited.width).toBeUndefined();
    expect(edited.projectId).toBeUndefined();
    expect(await w.deleteNote({ id: note.id })).toEqual(edited);
    expect(w.boards.noteRows.size).toBe(0);
    expect(types(w)).toEqual(['board.changed', 'board.changed', 'board.changed']);
    await expect(w.deleteNote({ id: note.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const back = { workspaceId: MAIN_WORKSPACE_ID, id: note.id, text: 'final', x: 1, y: 2 };
    expect(await w.addNote(back)).toMatchObject({ id: note.id, text: 'final' });
    await expect(w.addNote(back)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'taken' },
    });
  });

  it('refuses the anonymous session’s board and a section of another workspace', async () => {
    const w = world([]);
    await expect(
      w.addNote({ workspaceId: SESSION_WORKSPACE.id, text: 'x', x: 0, y: 0 }),
    ).rejects.toMatchObject({ code: 'CONFLICT', details: { reason: 'anonymous' } });
    await expect(
      w.addNote({ workspaceId: MAIN_WORKSPACE_ID, text: 'x', x: 0, y: 0, projectId: SESSION.id }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', details: { reason: 'workspaces' } });
  });
});

describe('releasing the notes of a section', () => {
  it('puts each note on the board where it stands, for a section moved and one in the row', async () => {
    const w = world([frameOf(1, T1), inB(2)]);
    const release = makeReleaseSectionNotes({
      boards: w.boards,
      frames: w.moves.repo,
      projects: w.moves.projects,
      workspaces: makeMemoryWorkspaces([SESSION_WORKSPACE]),
      bus: w.bus,
    });
    const inA = await w.addNote({
      workspaceId: MAIN_WORKSPACE_ID,
      text: 'a',
      x: 10,
      y: 20,
      projectId: A.id,
    });
    const inRow = await w.addNote({
      workspaceId: MAIN_WORKSPACE_ID,
      text: 'b',
      x: 10,
      y: 20,
      projectId: B.id,
    });
    const before = layoutBoard(await w.get({ workspaceId: MAIN_WORKSPACE_ID })).notes;
    const standing = (id: string) => before.find((one) => one.id === id)?.box;

    release(A);
    release(B);
    const [freedA, freedB] = [
      w.boards.noteRows.get(inA.id)?.note,
      w.boards.noteRows.get(inRow.id)?.note,
    ];
    expect(freedA).toMatchObject({ x: standing(inA.id)?.x, y: standing(inA.id)?.y });
    expect(freedB).toMatchObject({ x: standing(inRow.id)?.x, y: standing(inRow.id)?.y });
    expect(freedA?.projectId).toBeUndefined();
    expect(freedB?.projectId).toBeUndefined();
  });
});
