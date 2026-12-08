import { z } from 'zod';

import { BytesSchema } from './download.ts';
import { PATH_REFUSAL_REASONS, PATH_REFUSAL_WHATS } from './path-refusal.ts';
import { FolderPathSchema } from './settings.ts';

/**
 * Input of `gallery.move`: the gallery is moved as a unit. `from` is the
 * folder the moved projects lie in (default: `paths.gallery`, else `<data-dir>\projects`, where
 * the sandbox lives); every project whose output root is `from` or inside it moves to the same
 * place under `to`; projects elsewhere stay. `to` is judged like any output root.
 */
export const GalleryMoveInputSchema = z.strictObject({
  from: FolderPathSchema.optional(),
  to: FolderPathSchema,
});
/** Input of `gallery.move` (input side: before the folders are tidied). */
export type GalleryMoveInput = z.input<typeof GalleryMoveInputSchema>;

/**
 * Where a move is: `checking` the files (every one is read and compared before a byte is copied, with no count yet), then
 * `copying` them (copied and checked one by one), then `switching` the rows, then `clearing` the old folder of what the copy proved.
 */
export const GALLERY_MOVE_PHASES = ['checking', 'copying', 'switching', 'clearing'] as const;

/** Why a move failed: the old gallery `changed` under the copy, or the `copy` (or the switch) failed. */
export const GALLERY_MOVE_CAUSES = ['changed', 'copy'] as const;

/**
 * Where the gallery move stands: `idle` until a move starts after the studio started;
 * `moving` with its progress; `done`; or `failed` with the reason. A failed move changed no row:
 * the files it copied stay in `to` (counted by `copied`), and the old folder is never touched. A done move has cleared the old folder
 * of every file whose copy is proven (`stayed` counts the ones it left).
 */
export const GalleryMoveStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('idle') }),
  z.object({
    state: z.literal('moving'),
    from: z.string().min(1),
    to: z.string().min(1),
    phase: z.enum(GALLERY_MOVE_PHASES),
    /** Files the move covers (those already in `to` count as done at once). */
    files: z.int().nonnegative(),
    filesDone: z.int().nonnegative(),
    /** Their bytes. */
    bytes: BytesSchema,
    bytesDone: BytesSchema,
  }),
  z.object({
    state: z.literal('done'),
    from: z.string().min(1),
    to: z.string().min(1),
    /** Projects whose output root moved. */
    projects: z.int().nonnegative(),
    files: z.int().nonnegative(),
    bytes: BytesSchema,
    /** Files of the old folder the clear left in place (a copy not proven, a file a row names, a file the move never copied). */
    stayed: z.int().nonnegative(),
    /**
     * Set when the move itself is complete but `paths.gallery` could not be saved: the default for
     * new projects stays where it was, and the SPA says so in its own words.
     */
    defaultNotSaved: z.literal(true).optional(),
  }),
  z.object({
    state: z.literal('failed'),
    from: z.string().min(1),
    to: z.string().min(1),
    /** One human English line (for the CLI and agents); the SPA words `cause` itself. */
    reason: z.string().min(1),
    /** `changed`: the old gallery changed while it was copied; `copy`: anything else (a copy, a check or the rows). */
    cause: z.enum(GALLERY_MOVE_CAUSES),
    /** Files this run put into `to` before it stopped; they stay there for the user to look at. */
    copied: z.int().nonnegative(),
  }),
]);
/** Where the gallery move stands. */
export type GalleryMoveStatus = z.infer<typeof GalleryMoveStatusSchema>;

/** Input of `gallery.room`: the folder the user is thinking of moving the gallery to. */
export const GalleryRoomInputSchema = z.strictObject({ to: FolderPathSchema });
/** Input of `gallery.room` (input side: before the folder is tidied). */
export type GalleryRoomInput = z.input<typeof GalleryRoomInputSchema>;

/**
 * What the move ask shows: the weight of what `gallery.move` would copy to `to` and the free room on the drive that
 * holds `to`. Either is `null` when it cannot be told (a folder that cannot be read, a drive that does not answer): the ask then
 * shows the count of projects and no free room. Unlike a folder at rest (`FolderFactSchema`: a background weighing, the last
 * one's figure), both figures are worked out for the call that asks.
 */
export const GalleryRoomSchema = z.object({
  /** Bytes of the files `gallery.move` would copy to `to`, counted now; `null` when the pair is refused or a file would not be copied. */
  bytes: BytesSchema.nullable(),
  /** Free bytes on the drive that holds `to`, read at the call; `null` when the drive does not answer. */
  free: BytesSchema.nullable(),
});
/** What the move ask shows: the weight to move and the room it moves into. */
export type GalleryRoom = z.infer<typeof GalleryRoomSchema>;

/**
 * Why a folder cannot hold the engines and the models, beside its room: `rule` is a folder the studio's rules refuse (`reason` and
 * `what` as the folder judge gave them), `not-writable` a folder nothing can be written in, `too-long` one longer than `max`
 * characters, the most the engine's deepest path allows below it.
 */
export const FolderRoomRefusalSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('rule'),
    reason: z.enum(PATH_REFUSAL_REASONS),
    what: z.enum(PATH_REFUSAL_WHATS).optional(),
  }),
  z.object({ kind: z.literal('not-writable') }),
  z.object({ kind: z.literal('too-long'), max: z.number().int().positive() }),
]);
/** Why a folder cannot hold the engines and the models. */
export type FolderRoomRefusal = z.infer<typeof FolderRoomRefusalSchema>;

/**
 * What the ask shows for a folder move of any kind: the weight to move (the engine's is an estimate) and the room on the target's
 * drive. For the Onart folder (`root`) it also says why the folder could not take the models and the engines (`refusal`), the room
 * aside, which the caller judges against what it means to put there; absent when it can, and for the other kinds.
 */
export const FolderRoomSchema = GalleryRoomSchema.extend({
  refusal: FolderRoomRefusalSchema.optional(),
});
/** What the ask shows for a folder move of any kind. */
export type FolderRoom = z.infer<typeof FolderRoomSchema>;

/**
 * The folders one move covers, as the table of kinds names them: the gallery, the models folder, the engine's, and the Onart folder
 * (`root`) that holds the models and the engines, which a move carries together as one.
 */
export const FOLDER_MOVE_KINDS = ['gallery', 'models', 'engine', 'root'] as const;

/** One of {@link FOLDER_MOVE_KINDS}. */
export const FolderMoveKindSchema = z.enum(FOLDER_MOVE_KINDS);
/** The folder a move covers. */
export type FolderMoveKind = z.infer<typeof FolderMoveKindSchema>;

/**
 * Input of `folders.move`: the kind and the new folder. `from` is the folder moved away from (default: the folder in force, which is
 * what a move back names after a finished one). The gallery's `from` is its unit's, as in `gallery.move`.
 */
export const FolderMoveInputSchema = z.strictObject({
  kind: FolderMoveKindSchema,
  from: FolderPathSchema.optional(),
  to: FolderPathSchema,
});
/** Input of `folders.move` (input side: before the folders are tidied). */
export type FolderMoveInput = z.input<typeof FolderMoveInputSchema>;

/** Input of `folders.room`: the kind and the folder the user is thinking of moving it to. */
export const FolderRoomInputSchema = z.strictObject({
  kind: FolderMoveKindSchema,
  to: FolderPathSchema,
});
/** Input of `folders.room` (input side). */
export type FolderRoomInput = z.input<typeof FolderRoomInputSchema>;

/**
 * Where a move is: `checking` the files, `copying` them (the engine is `rebuilding` at the target instead), `switching` the folder
 * in force, then `clearing` the old one. Nothing before `switching` is undone by a stop: the old folder stays in force.
 */
export const FOLDER_MOVE_PHASES = [
  'checking',
  'copying',
  'rebuilding',
  'switching',
  'clearing',
] as const;

/** Why a move failed: the old folder `changed` under the copy, the move was `cancelled`, or the `copy` (or the switch) failed. */
export const FOLDER_MOVE_CAUSES = ['changed', 'copy', 'cancelled'] as const;

const ends = { from: z.string().min(1), to: z.string().min(1) };

/**
 * Where the move of a folder stands: `idle` until one started after the studio did; `moving` with its progress; `done`, with how
 * many files of the old folder stayed (a file the move did not copy, or whose copy did not match); or `failed`, which changed
 * nothing in force and keeps every source file (`stayed` counts them, `copied` what reached the target).
 */
export const FolderMoveStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('idle') }),
  z.object({
    state: z.literal('moving'),
    kind: FolderMoveKindSchema,
    ...ends,
    phase: z.enum(FOLDER_MOVE_PHASES),
    files: z.int().nonnegative(),
    filesDone: z.int().nonnegative(),
    bytes: BytesSchema,
    bytesDone: BytesSchema,
    /** Whether `folders.cancel` can still stop it: no, once the folder in force switched. */
    cancellable: z.boolean(),
  }),
  z.object({
    state: z.literal('done'),
    kind: FolderMoveKindSchema,
    ...ends,
    files: z.int().nonnegative(),
    bytes: BytesSchema,
    /** Files of the old folder the clear left in place. */
    stayed: z.int().nonnegative(),
    /** The gallery's projects whose output root moved. */
    projects: z.int().nonnegative().optional(),
    defaultNotSaved: z.literal(true).optional(),
  }),
  z.object({
    state: z.literal('failed'),
    kind: FolderMoveKindSchema,
    ...ends,
    /** One human English line; the SPA words `cause` itself. */
    reason: z.string().min(1),
    cause: z.enum(FOLDER_MOVE_CAUSES),
    copied: z.int().nonnegative(),
    stayed: z.int().nonnegative(),
  }),
]);
/** Where the move of a folder stands. */
export type FolderMoveStatus = z.infer<typeof FolderMoveStatusSchema>;
