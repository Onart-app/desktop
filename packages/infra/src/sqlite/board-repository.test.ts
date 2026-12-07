/** The board over SQLite: its three tables and where each row ends (a card's purge or move, a project's removal or move, a workspace's removal). */
import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeSqliteBoard } from './board-repository.ts';
import { makeSqliteFrames } from './frame-repository.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteWorkspaces } from './workspace-repository.ts';
import { AT, database, insertFrame, useFeedDatabase } from './turn-feed-fixture.ts';

import type { BoardNote, FrameId, NoteId, ProjectId, WorkspaceId } from '@onart/contracts';

useFeedDatabase();

const A: ProjectId = 'prj_aaaaaaaaaa';
const B: ProjectId = 'prj_bbbbbbbbbb';
const WORK: WorkspaceId = 'wsp_bbbbbbbbbb';
const idOf = (n: number): FrameId => `frm_${String(n).padStart(10, '0')}`;
const noteId = (n: number): NoteId => `nte_${String(n).padStart(10, '0')}`;

const board = () => makeSqliteBoard(database.db);
const frames = () => makeSqliteFrames(database.db);
const projects = () => makeSqliteProjects(database.db);

const note = (n: number, over: Partial<BoardNote> = {}): BoardNote => ({
  id: noteId(n),
  x: 1,
  y: 2,
  text: `note ${String(n)}`,
  author: 'user',
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const count = (table: string): number =>
  Number(database.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n);

describe('makeSqliteBoard', () => {
  it('keeps places and orders the cards by when they were put, the later on top', () => {
    board().setPlaces([
      { kind: 'card', cardId: idOf(11), point: { x: 1, y: 1 } },
      { kind: 'card', cardId: idOf(12), point: { x: 2, y: 2 } },
      { kind: 'section', projectId: A, point: { x: 50, y: 60 } },
    ]);
    board().setPlaces([{ kind: 'card', cardId: idOf(11), point: { x: 9, y: 9 } }]);
    expect([...board().cardPlaces()].map(([id, place]) => [id, place.x])).toEqual([
      [idOf(12), 2],
      [idOf(11), 9],
    ]);
    expect(board().sectionPlaces().get(A)).toEqual({ x: 50, y: 60 });
    board().dropCards([idOf(11)]);
    board().dropSections([A]);
    expect(count('board_cards')).toBe(1);
    expect(count('board_sections')).toBe(0);
  });

  it('writes notes: add, move into a section and back, edit, delete; a missing note is NOT_FOUND', () => {
    board().insertNote(MAIN_WORKSPACE_ID, note(1));
    board().setPlaces([{ kind: 'note', id: noteId(1), point: { x: 5, y: 6 }, projectId: A }]);
    expect(board().findNote(noteId(1))?.note).toMatchObject({ x: 5, y: 6, projectId: A });
    board().setPlaces([{ kind: 'note', id: noteId(1), point: { x: 7, y: 8 } }]);
    expect(board().findNote(noteId(1))?.note).toMatchObject({ x: 7, y: 8, projectId: A });
    board().setPlaces([{ kind: 'note', id: noteId(1), point: { x: 7, y: 8 }, projectId: null }]);
    expect(board().findNote(noteId(1))?.note.projectId).toBeUndefined();
    board().updateNote({
      ...note(1),
      text: 'changed',
      width: 300,
      updatedAt: '2026-11-15T10:00:00.000Z',
    });
    expect(board().notes(MAIN_WORKSPACE_ID)).toEqual([
      expect.objectContaining({ text: 'changed', width: 300, createdAt: AT }),
    ]);
    board().deleteNote(noteId(1));
    expect(() => {
      board().deleteNote(noteId(1));
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
    expect(() => {
      board().setPlaces([{ kind: 'note', id: noteId(2), point: { x: 0, y: 0 } }]);
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});

describe('where the board’s rows end', () => {
  it('follows the card when its main passes to another version, and ends with the main’s purge', () => {
    insertFrame(1, 1);
    insertFrame(1, 2, 'active', { cardId: idOf(11), asMain: false });
    board().setPlaces([{ kind: 'card', cardId: idOf(11), point: { x: 3, y: 4 } }]);
    frames().setMain(idOf(12));
    expect(board().cardPlaces().get(idOf(11))).toMatchObject({ x: 3, y: 4 });

    const main = frames().findById(idOf(12));
    frames().update({ ...main, status: 'trashed' } as NonNullable<typeof main>);
    expect(count('board_cards')).toBe(1);
    frames().update({ ...main, status: 'purged' } as NonNullable<typeof main>);
    expect(count('board_cards')).toBe(0);
  });

  it('ends when the card moves to another project, and stays through a restore in the same one', () => {
    insertFrame(1, 1);
    insertFrame(1, 2);
    board().setPlaces([
      { kind: 'card', cardId: idOf(11), point: { x: 1, y: 1 } },
      { kind: 'card', cardId: idOf(12), point: { x: 2, y: 2 } },
    ]);
    const first = frames().findById(idOf(11));
    frames().relocate({ ...first, status: 'trashed', trashedAt: 1 } as NonNullable<typeof first>);
    frames().relocate({ ...first, status: 'active' } as NonNullable<typeof first>);
    expect(count('board_cards')).toBe(2);

    const second = frames().findById(idOf(12));
    frames().relocate({
      ...second,
      projectId: B,
      threadId: 'thr_bbbbbbbbbb',
    } as NonNullable<typeof second>);
    expect([...board().cardPlaces().keys()]).toEqual([idOf(11)]);
  });

  it('ends with the project: a removal and a burial drop its cards and section and free its notes at their absolute place', () => {
    insertFrame(1, 1);
    board().setPlaces([
      { kind: 'section', projectId: A, point: { x: 100, y: 200 } },
      { kind: 'section', projectId: B, point: { x: 1000, y: 2000 } },
      { kind: 'card', cardId: idOf(11), point: { x: 1, y: 1 } },
    ]);
    board().insertNote(MAIN_WORKSPACE_ID, note(1, { projectId: A, x: 10, y: 20 }));
    board().insertNote(MAIN_WORKSPACE_ID, note(2, { projectId: B, x: 10, y: 20 }));
    board().insertNote(MAIN_WORKSPACE_ID, note(3, { projectId: A }));
    projects().bury(A, AT);
    expect([...board().sectionPlaces().keys()]).toEqual([B]);
    expect(count('board_cards')).toBe(0);
    expect(board().findNote(noteId(1))?.note).toMatchObject({ x: 110, y: 220 });
    expect(board().findNote(noteId(1))?.note.projectId).toBeUndefined();
    projects().remove(B);
    expect(count('board_sections')).toBe(0);
    expect(board().findNote(noteId(2))?.note).toMatchObject({ x: 1010, y: 2020 });
    expect(
      board()
        .notes(MAIN_WORKSPACE_ID)
        .every((one) => one.projectId === undefined),
    ).toBe(true);
  });

  it('keeps everything of a project sent to the trash, and a trashed card keeps its place', () => {
    insertFrame(1, 1, 'trashed');
    board().setPlaces([
      { kind: 'section', projectId: A, point: { x: 1, y: 1 } },
      { kind: 'card', cardId: idOf(11), point: { x: 2, y: 2 } },
    ]);
    board().insertNote(MAIN_WORKSPACE_ID, note(1, { projectId: A }));
    projects().softBury(A, AT);
    expect(count('board_sections') + count('board_cards')).toBe(2);
    expect(board().findNote(noteId(1))?.note.projectId).toBe(A);
  });

  it('moves a project’s notes with it to another workspace, and drops the board’s notes with a workspace', () => {
    database.db.exec(
      `INSERT INTO workspaces (id, name, kind, position, created_at) VALUES ('${WORK}', 'Робота', 'normal', 1, '${AT}')`,
    );
    board().insertNote(MAIN_WORKSPACE_ID, note(1, { projectId: A }));
    board().insertNote(MAIN_WORKSPACE_ID, note(2));
    projects().setWorkspace(A, WORK);
    expect(board().findNote(noteId(1))?.workspaceId).toBe(WORK);
    expect(board().findNote(noteId(2))?.workspaceId).toBe(MAIN_WORKSPACE_ID);

    projects().remove(A);
    makeSqliteWorkspaces(database.db).remove(WORK);
    expect(board().notes(WORK)).toEqual([]);
    expect(
      board()
        .notes(MAIN_WORKSPACE_ID)
        .map((one) => one.id),
    ).toEqual([noteId(2)]);
  });
});
