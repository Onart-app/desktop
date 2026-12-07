import { z } from 'zod';

import { MAX_FRAMES_PER_CALL } from './frame.ts';
import {
  CardIdSchema,
  FrameIdSchema,
  NoteIdSchema,
  ProjectIdSchema,
  TimestampSchema,
  WorkspaceIdSchema,
} from './ids.ts';
import { VoteSchema } from './pick.ts';
import { AuthorSchema } from './request.ts';

/** The farthest a place may lie from the board's origin, in world units, on either axis. */
export const BOARD_PLACE_LIMIT = 1e7;

/** The longest note, in characters. */
export const BOARD_NOTE_TEXT_MAX = 4000;

/** The most things one `board.place` call puts. */
export const BOARD_MAX_ITEMS = MAX_FRAMES_PER_CALL;

/** A coordinate of the board: finite and within {@link BOARD_PLACE_LIMIT}. */
const CoordinateSchema = z.number().min(-BOARD_PLACE_LIMIT).max(BOARD_PLACE_LIMIT);

/** A point of the board, in world units (1 unit = 1 CSS px at zoom 1). */
export const BoardPointSchema = z.object({ x: CoordinateSchema, y: CoordinateSchema });
/** A point of the board. */
export type BoardPoint = z.infer<typeof BoardPointSchema>;

/** The place of a moved frame: where it stands relative to its section's anchor, and when it was put (later is drawn on top). */
export const BoardCardPlaceSchema = BoardPointSchema.extend({ seq: z.int().nonnegative() });
/** The place of a moved frame. */
export type BoardCardPlace = z.infer<typeof BoardCardPlaceSchema>;

/**
 * A frame of the board as `board.get` lists it: a card's main, compact (1,700 of them stay near 120 KB). `cardId` is absent when it
 * is `id` (read it with `cardIdOf`); `vote` and `favorite` are absent when there is none; `at` is present on a moved frame only.
 */
export const BoardFrameSchema = z.object({
  id: FrameIdSchema,
  cardId: CardIdSchema.optional(),
  w: z.int().positive(),
  h: z.int().positive(),
  vote: VoteSchema.optional(),
  favorite: z.literal(true).optional(),
  at: BoardCardPlaceSchema.optional(),
});
/** A frame of the board. */
export type BoardFrame = z.infer<typeof BoardFrameSchema>;

/**
 * A section of the board: a collection (project) of the workspace and its active cards, in the gallery's own order. `at` is the
 * stored place of a moved section (its anchor); absent while the section stands in the row.
 */
export const BoardSectionSchema = z.object({
  projectId: ProjectIdSchema,
  name: z.string(),
  at: BoardPointSchema.optional(),
  frames: z.array(BoardFrameSchema),
});
/** A section of the board. */
export type BoardSection = z.infer<typeof BoardSectionSchema>;

/**
 * A note: text with a place. In a section (`projectId`) `x` and `y` are relative to the section's anchor and it moves with the
 * section; on the board they are absolute. `width` absent = the default width.
 */
export const BoardNoteSchema = BoardPointSchema.extend({
  id: NoteIdSchema,
  projectId: ProjectIdSchema.optional(),
  width: z.number().positive().max(BOARD_PLACE_LIMIT).optional(),
  text: z.string().min(1).max(BOARD_NOTE_TEXT_MAX),
  author: AuthorSchema,
  createdAt: TimestampSchema,
  updatedAt: TimestampSchema,
});
/** A note. */
export type BoardNote = z.infer<typeof BoardNoteSchema>;

/** The board of a workspace as `board.get` answers: its sections in the projects panel's order, and its notes. */
export const BoardSchema = z.object({
  workspaceId: WorkspaceIdSchema,
  sections: z.array(BoardSectionSchema),
  notes: z.array(BoardNoteSchema),
});
/** The board of a workspace. */
export type Board = z.infer<typeof BoardSchema>;

/** Input of `board.get`. */
export const BoardGetInputSchema = z.strictObject({ workspaceId: WorkspaceIdSchema });
/** Input of `board.get`. */
export type BoardGetInput = z.infer<typeof BoardGetInputSchema>;

/**
 * One thing `board.place` puts. A frame's and a note's `x`, `y` are relative to the anchor of the section they end in; a section's
 * and a board note's are absolute. A frame with another `projectId` moves into that project first; a note with a `projectId` joins
 * that section, one with `null` goes onto the board, one with none stays where it is.
 */
export const BoardPlaceItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('frame'),
    id: FrameIdSchema,
    x: CoordinateSchema,
    y: CoordinateSchema,
    projectId: ProjectIdSchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('section'),
    id: ProjectIdSchema,
    x: CoordinateSchema,
    y: CoordinateSchema,
  }),
  z.strictObject({
    kind: z.literal('note'),
    id: NoteIdSchema,
    x: CoordinateSchema,
    y: CoordinateSchema,
    projectId: ProjectIdSchema.nullable().optional(),
  }),
]);
/** One thing `board.place` puts. */
export type BoardPlaceItem = z.infer<typeof BoardPlaceItemSchema>;

/** Input of `board.place`: things of one workspace, and who acts (default `user`). */
export const BoardPlaceInputSchema = z.strictObject({
  items: z.array(BoardPlaceItemSchema).min(1).max(BOARD_MAX_ITEMS),
  author: AuthorSchema.optional(),
});
/** Input of `board.place`. */
export type BoardPlaceInput = z.infer<typeof BoardPlaceInputSchema>;

/**
 * Output of `board.place`: for each item of the call, in order, where it stood before: `was` is its stored place (`null` = it
 * flowed, never moved) and `projectId` the section it stood in (a frame's project, a note's section or `null` for a note on the
 * board, as `board.place` takes it back; absent for a section). Putting each `was` back (a frame into its old `projectId`), and unplacing the ones that were `null`, undoes the call.
 */
export const BoardPlacedSchema = z.object({
  workspaceId: WorkspaceIdSchema,
  items: z.array(
    z.object({
      kind: z.enum(['frame', 'section', 'note']),
      id: z.string(),
      was: BoardPointSchema.nullable(),
      projectId: ProjectIdSchema.nullable().optional(),
    }),
  ),
});
/** Output of `board.place`. */
export type BoardPlaced = z.infer<typeof BoardPlacedSchema>;

/** A thing `board.unplace` drops the stored place of: a frame (its card) or a section. */
export const BoardUnplaceItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('frame'), id: FrameIdSchema }),
  z.strictObject({ kind: z.literal('section'), id: ProjectIdSchema }),
]);
/** A thing `board.unplace` drops the stored place of. */
export type BoardUnplaceItem = z.infer<typeof BoardUnplaceItemSchema>;

/**
 * Input of `board.unplace`, «Розкласти заново»: drops the stored places of the whole board, of one section (`projectId`: the
 * section's own and its frames', never a note's) or of the named `items` alone.
 */
export const BoardUnplaceInputSchema = z.strictObject({
  workspaceId: WorkspaceIdSchema,
  projectId: ProjectIdSchema.optional(),
  items: z.array(BoardUnplaceItemSchema).min(1).max(BOARD_MAX_ITEMS).optional(),
});
/** Input of `board.unplace`. */
export type BoardUnplaceInput = z.infer<typeof BoardUnplaceInputSchema>;

/** Output of `board.unplace`: the places it dropped, which `board.place` puts back (the frames in their order of putting). */
export const BoardUnplacedSchema = z.object({
  workspaceId: WorkspaceIdSchema,
  sections: z.array(BoardPointSchema.extend({ projectId: ProjectIdSchema })),
  frames: z.array(BoardPointSchema.extend({ id: FrameIdSchema, projectId: ProjectIdSchema })),
});
/** Output of `board.unplace`. */
export type BoardUnplaced = z.infer<typeof BoardUnplacedSchema>;

/**
 * Input of `board.note.add`: a note at a place (see {@link BoardNoteSchema} for what the place is relative to). `id` puts a deleted
 * note back under its own id (the undo of `board.note.delete`, so the history that names it still finds it); `CONFLICT` when a
 * note has it.
 */
export const BoardNoteAddInputSchema = z.strictObject({
  id: NoteIdSchema.optional(),
  workspaceId: WorkspaceIdSchema,
  text: z.string().trim().min(1).max(BOARD_NOTE_TEXT_MAX),
  x: CoordinateSchema,
  y: CoordinateSchema,
  width: z.number().positive().max(BOARD_PLACE_LIMIT).optional(),
  projectId: ProjectIdSchema.optional(),
  author: AuthorSchema.optional(),
});
/** Input of `board.note.add`. */
export type BoardNoteAddInput = z.infer<typeof BoardNoteAddInputSchema>;

/**
 * Input of `board.note.edit`: the fields given change, the rest stay. `width: null` returns the default width; `projectId` moves the
 * note into a section, `null` onto the board (with the `x`, `y` it should stand at then).
 */
export const BoardNoteEditInputSchema = z.strictObject({
  id: NoteIdSchema,
  text: z.string().trim().min(1).max(BOARD_NOTE_TEXT_MAX).optional(),
  x: CoordinateSchema.optional(),
  y: CoordinateSchema.optional(),
  width: z.number().positive().max(BOARD_PLACE_LIMIT).nullable().optional(),
  projectId: ProjectIdSchema.nullable().optional(),
});
/** Input of `board.note.edit`. */
export type BoardNoteEditInput = z.infer<typeof BoardNoteEditInputSchema>;

/** Input of `board.note.delete`. */
export const BoardNoteDeleteInputSchema = z.strictObject({ id: NoteIdSchema });
/** Input of `board.note.delete`. */
export type BoardNoteDeleteInput = z.infer<typeof BoardNoteDeleteInputSchema>;

/** Data of a `board.changed` event: the workspace whose board was changed (a place, a note, a reset); its sections are read again. */
export const BoardChangeSchema = z.object({ workspaceId: WorkspaceIdSchema });
/** Data of a `board.changed` event. */
export type BoardChange = z.infer<typeof BoardChangeSchema>;
