import { base } from './api-base.ts';
import {
  BoardGetInputSchema,
  BoardNoteAddInputSchema,
  BoardNoteDeleteInputSchema,
  BoardNoteEditInputSchema,
  BoardNoteSchema,
  BoardPlaceInputSchema,
  BoardPlacedSchema,
  BoardSchema,
  BoardUnplaceInputSchema,
  BoardUnplacedSchema,
} from './board.ts';

/**
 * The `board` group of the API: one board per workspace, where its collections (projects) stand as sections of frames, and notes
 * lie beside them. The layout is computed from this data by `layoutBoard`; the studio stores only what was moved or written. Every
 * write emits `board.changed`. The anonymous session has no board (`CONFLICT`, `details.reason: 'anonymous'`). Any host.
 */
export const boardProcedures = {
  /**
   * The board of a workspace in one answer: its sections in the projects panel's order with their active cards (compact), the stored
   * places of what was moved, and the notes. `NOT_FOUND` for an unknown workspace; `CONFLICT` (`anonymous`) for the session's.
   */
  get: base.input(BoardGetInputSchema).output(BoardSchema),
  /**
   * Stores the places of frames, sections and notes of one workspace. A frame with another `projectId` moves into that project first,
   * as `frames.move` does (its refusals stand: `CONFLICT` `in-use`, `unsettled`, `unreachable`, `unreadable`), and stands at the place
   * given there. Nothing is stored when any item is refused. Answers what each item stood as, for the undo. `NOT_FOUND` for an
   * unknown thing; `INVALID_INPUT` for things of several workspaces or a frame in the trash.
   */
  place: base.input(BoardPlaceInputSchema).output(BoardPlacedSchema),
  /**
   * «Розкласти заново»: drops the stored places of the board, of one section (its own and its frames') or of the named things, so
   * they flow again. Notes keep theirs. Answers what it dropped. `NOT_FOUND` for an unknown workspace or project.
   */
  unplace: base.input(BoardUnplaceInputSchema).output(BoardUnplacedSchema),
  note: {
    /** Writes a note and answers it; its author is who calls. `NOT_FOUND` for an unknown workspace or project; `CONFLICT` (`anonymous`). */
    add: base.input(BoardNoteAddInputSchema).output(BoardNoteSchema),
    /** Changes the fields of a note given and answers it. `NOT_FOUND` for an unknown note or project. */
    edit: base.input(BoardNoteEditInputSchema).output(BoardNoteSchema),
    /** Deletes a note and answers it (adding it back with its id, text and place undoes the delete). `NOT_FOUND`. */
    delete: base.input(BoardNoteDeleteInputSchema).output(BoardNoteSchema),
  },
};
