import type {
  BoardCardPlace,
  BoardNote,
  BoardPoint,
  CardId,
  NoteId,
  ProjectId,
  WorkspaceId,
} from '@onart/contracts';

/** A place `BoardRepository.setPlaces` stores. */
export type PlaceWrite =
  | { readonly kind: 'section'; readonly projectId: ProjectId; readonly point: BoardPoint }
  | { readonly kind: 'card'; readonly cardId: CardId; readonly point: BoardPoint }
  | {
      readonly kind: 'note';
      readonly id: NoteId;
      readonly point: BoardPoint;
      /** The note's section after the write: `null` puts it on the board, `undefined` leaves it where it is. */
      readonly projectId?: ProjectId | null | undefined;
    };

/**
 * Where the board's own rows are kept (infra: SQLite). Synchronous like the other repositories: one writer. What a section or a
 * frame is comes from the project and frame repositories; this holds only what was moved or written.
 */
export interface BoardRepository {
  /** The stored anchors of the moved sections. */
  sectionPlaces(): ReadonlyMap<ProjectId, BoardPoint>;
  /** The stored places of the moved cards, relative to their sections. */
  cardPlaces(): ReadonlyMap<CardId, BoardCardPlace>;
  /** The notes of a workspace, oldest first. */
  notes(workspaceId: WorkspaceId): BoardNote[];
  /** A note and the workspace it is in. */
  findNote(id: NoteId): { note: BoardNote; workspaceId: WorkspaceId } | undefined;
  /**
   * Stores the places in one transaction; a card takes the next `seq` (the later put is drawn on top), so those of one call keep
   * the order given.
   */
  setPlaces(writes: readonly PlaceWrite[]): void;
  /** Drops the stored places of sections; one that has none is left alone. */
  dropSections(projectIds: readonly ProjectId[]): void;
  /** Drops the stored places of cards; one that has none is left alone. */
  dropCards(cardIds: readonly CardId[]): void;
  /** Adds a note to a workspace. */
  insertNote(workspaceId: WorkspaceId, note: BoardNote): void;
  /** Writes the fields of a note given (its author and creation time never change). @throws {AppError} `NOT_FOUND`. */
  updateNote(note: BoardNote): void;
  /** Deletes a note. @throws {AppError} `NOT_FOUND`. */
  deleteNote(id: NoteId): void;
}
