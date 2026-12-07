import { AppError } from '@onart/contracts';

import type {
  BoardCardPlace,
  BoardNote,
  BoardPoint,
  CardId,
  NoteId,
  ProjectId,
  WorkspaceId,
} from '@onart/contracts';
import type { BoardRepository } from '../application/ports.ts';

/** An in-memory `BoardRepository`: what the board's three tables keep; the maps are readable by a test. */
export interface MemoryBoard extends BoardRepository {
  readonly sections: Map<ProjectId, BoardPoint>;
  readonly cards: Map<CardId, BoardCardPlace>;
  readonly noteRows: Map<NoteId, { note: BoardNote; workspaceId: WorkspaceId }>;
}

const notFound = (id: NoteId): AppError =>
  new AppError('NOT_FOUND', `No note ${id}`, { details: { id } });

/** Builds an empty `MemoryBoard`. */
export const makeMemoryBoard = (): MemoryBoard => {
  const sections = new Map<ProjectId, BoardPoint>();
  const cards = new Map<CardId, BoardCardPlace>();
  const noteRows = new Map<NoteId, { note: BoardNote; workspaceId: WorkspaceId }>();
  let seq = 0;
  return {
    sections,
    cards,
    noteRows,
    sectionPlaces: () => new Map(sections),
    cardPlaces: () => new Map(cards),
    notes: (workspaceId) =>
      [...noteRows.values()]
        .filter((row) => row.workspaceId === workspaceId)
        .map((row) => row.note),
    findNote: (id) => noteRows.get(id),
    setPlaces: (writes) => {
      for (const write of writes) {
        if (write.kind === 'section') {
          sections.set(write.projectId, { ...write.point });
        } else if (write.kind === 'card') {
          seq += 1;
          cards.set(write.cardId, { ...write.point, seq });
        } else {
          const row = noteRows.get(write.id);
          if (row === undefined) {
            throw notFound(write.id);
          }
          const { projectId: before, ...rest } = row.note;
          const section = write.projectId === undefined ? before : (write.projectId ?? undefined);
          row.note = {
            ...rest,
            ...write.point,
            ...(section === undefined ? {} : { projectId: section }),
          };
        }
      }
    },
    dropSections: (ids) => {
      for (const id of ids) {
        sections.delete(id);
      }
    },
    dropCards: (ids) => {
      for (const id of ids) {
        cards.delete(id);
      }
    },
    insertNote: (workspaceId, note) => {
      noteRows.set(note.id, { note, workspaceId });
    },
    updateNote: (note) => {
      const row = noteRows.get(note.id);
      if (row === undefined) {
        throw notFound(note.id);
      }
      row.note = note;
    },
    deleteNote: (id) => {
      if (!noteRows.delete(id)) {
        throw notFound(id);
      }
    },
  };
};
