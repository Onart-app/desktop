import { AppError, BoardNoteSchema } from '@onart/contracts';
import { z } from 'zod';

import { inTransaction } from './transaction.ts';

import type { BoardNote, CardId, NoteId, ProjectId, WorkspaceId } from '@onart/contracts';
import type { BoardRepository, PlaceWrite } from '@onart/core';
import type { DatabaseSync, SQLInputValue, StatementSync } from 'node:sqlite';

const NoteRowSchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  project_id: z.string().nullable(),
  x: z.number(),
  y: z.number(),
  width: z.number().nullable(),
  text: z.string(),
  author: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
});

const PlaceRowSchema = z.object({
  id: z.string(),
  x: z.number(),
  y: z.number(),
  seq: z.number().optional(),
});

const NOTE_COLUMNS =
  'id, workspace_id, project_id, x, y, width, text, author, created_at, updated_at';

/** A row as a note and its workspace, checked against the contract on read. */
const toNote = (row: unknown): { note: BoardNote; workspaceId: WorkspaceId } => {
  const parsed = NoteRowSchema.parse(row);
  return {
    workspaceId: parsed.workspace_id as WorkspaceId,
    note: BoardNoteSchema.parse({
      id: parsed.id,
      ...(parsed.project_id === null ? {} : { projectId: parsed.project_id }),
      x: parsed.x,
      y: parsed.y,
      ...(parsed.width === null ? {} : { width: parsed.width }),
      text: parsed.text,
      author: parsed.author,
      createdAt: parsed.created_at,
      updatedAt: parsed.updated_at,
    }),
  };
};

const notFound = (id: NoteId): AppError =>
  new AppError('NOT_FOUND', `No note ${id}`, { details: { id } });

type NoteStore = Pick<
  BoardRepository,
  'notes' | 'findNote' | 'insertNote' | 'updateNote' | 'deleteNote'
>;

/** The notes' reads and writes. */
const makeNotes = (db: DatabaseSync): NoteStore => {
  const notes = db.prepare(
    `SELECT ${NOTE_COLUMNS} FROM board_notes WHERE workspace_id = ? ORDER BY created_at, rowid`,
  );
  const noteById = db.prepare(`SELECT ${NOTE_COLUMNS} FROM board_notes WHERE id = ?`);
  const insertNote = db.prepare(
    `INSERT INTO board_notes (${NOTE_COLUMNS})
       VALUES (:id, :workspaceId, :projectId, :x, :y, :width, :text, :author, :createdAt, :updatedAt)`,
  );
  const updateNote = db.prepare(
    `UPDATE board_notes SET project_id = :projectId, x = :x, y = :y, width = :width, text = :text, updated_at = :updatedAt
       WHERE id = :id`,
  );
  const removeNote = db.prepare('DELETE FROM board_notes WHERE id = ?');
  const noteParams = (note: BoardNote): Record<string, SQLInputValue> => ({
    id: note.id,
    projectId: note.projectId ?? null,
    x: note.x,
    y: note.y,
    width: note.width ?? null,
    text: note.text,
    updatedAt: note.updatedAt,
  });
  return {
    notes: (workspaceId) => notes.all(workspaceId).map((row) => toNote(row).note),
    findNote: (id) => {
      const row = noteById.get(id);
      return row === undefined ? undefined : toNote(row);
    },
    insertNote: (workspaceId, note) => {
      insertNote.run({
        ...noteParams(note),
        workspaceId,
        author: note.author,
        createdAt: note.createdAt,
      });
    },
    updateNote: (note) => {
      if (Number(updateNote.run(noteParams(note)).changes) === 0) {
        throw notFound(note.id);
      }
    },
    deleteNote: (id) => {
      if (Number(removeNote.run(id).changes) === 0) {
        throw notFound(id);
      }
    },
  };
};

type PlaceStore = Pick<
  BoardRepository,
  'sectionPlaces' | 'cardPlaces' | 'dropSections' | 'dropCards'
>;

/** The places' reads and drops. */
const makePlaces = (db: DatabaseSync): PlaceStore => {
  const sections = db.prepare('SELECT project_id AS id, x, y FROM board_sections');
  const cards = db.prepare('SELECT card_id AS id, x, y, seq FROM board_cards ORDER BY seq');
  const dropSection = db.prepare('DELETE FROM board_sections WHERE project_id = ?');
  const dropCard = db.prepare('DELETE FROM board_cards WHERE card_id = ?');
  const eachOf = (statement: StatementSync, ids: readonly string[]): void => {
    inTransaction(db, () => {
      for (const id of ids) {
        statement.run(id);
      }
    });
  };
  return {
    sectionPlaces: () =>
      new Map(
        sections.all().map((row) => {
          const { id, x, y } = PlaceRowSchema.parse(row);
          return [id as ProjectId, { x, y }];
        }),
      ),
    cardPlaces: () =>
      new Map(
        cards.all().map((row) => {
          const { id, x, y, seq } = PlaceRowSchema.parse(row);
          return [id as CardId, { x, y, seq: seq ?? 0 }];
        }),
      ),
    dropSections: (ids) => {
      eachOf(dropSection, ids);
    },
    dropCards: (ids) => {
      eachOf(dropCard, ids);
    },
  };
};

/**
 * core's `BoardRepository` over `board_sections`, `board_cards` and `board_notes` (migration 029). A moved frame's place is
 * kept by its card, so it follows the card's main for free; the other ends of these rows (a card's purge or move, a project's
 * removal or move, a workspace's removal) are written where those rows go (`frame-repository.ts`, `project-repository.ts`,
 * `workspace-repository.ts`).
 */
export const makeSqliteBoard = (db: DatabaseSync): BoardRepository => {
  const putSection = db.prepare(
    `INSERT INTO board_sections (project_id, x, y) VALUES (:id, :x, :y)
       ON CONFLICT (project_id) DO UPDATE SET x = excluded.x, y = excluded.y`,
  );
  const putCard = db.prepare(
    `INSERT INTO board_cards (card_id, x, y, seq)
       VALUES (:id, :x, :y, (SELECT COALESCE(MAX(seq), 0) + 1 FROM board_cards))
       ON CONFLICT (card_id) DO UPDATE SET x = excluded.x, y = excluded.y, seq = excluded.seq`,
  );
  const putNote = db.prepare(
    `UPDATE board_notes SET x = :x, y = :y, project_id = CASE WHEN :moves = 1 THEN :projectId ELSE project_id END
       WHERE id = :id`,
  );
  const write = (one: PlaceWrite): void => {
    if (one.kind === 'section') {
      putSection.run({ id: one.projectId, ...one.point });
    } else if (one.kind === 'card') {
      putCard.run({ id: one.cardId, ...one.point });
    } else if (
      Number(
        putNote.run({
          id: one.id,
          ...one.point,
          moves: one.projectId === undefined ? 0 : 1,
          projectId: one.projectId ?? null,
        }).changes,
      ) === 0
    ) {
      throw notFound(one.id);
    }
  };
  return {
    ...makePlaces(db),
    ...makeNotes(db),
    setPlaces: (writes) => {
      inTransaction(db, () => {
        writes.forEach(write);
      });
    },
  };
};
