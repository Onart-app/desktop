import { z } from 'zod';

import {
  CardIdSchema,
  FrameIdSchema,
  JobIdSchema,
  ProjectIdSchema,
  ThreadIdSchema,
  TimestampSchema,
  TurnIdSchema,
} from './ids.ts';
import { JobProgressSchema, JobStateSchema } from './job.ts';
import { FrameStatusSchema, GroundSchema } from './frame.ts';
import { ModeNameSchema, ModelIdSchema, ProfileNameSchema } from './manifest.ts';
import { VoteSchema } from './pick.ts';
import { AspectSchema, AuthorKindSchema, AuthorSchema } from './request.ts';

/**
 * Input of `turns.list`: a project (optionally one thread) and an opaque cursor, newest first.
 * `author` keeps only the user's turns and notes, or only the agents' (`onart run` and `onart post`).
 */
export const TurnsListInputSchema = z.strictObject({
  projectId: ProjectIdSchema,
  threadId: ThreadIdSchema.optional(),
  author: AuthorKindSchema.optional(),
  limit: z.int().positive().max(200).optional(),
  cursor: z.string().min(1).optional(),
});
/** Input of `turns.list`. */
export type TurnsListInput = z.infer<typeof TurnsListInputSchema>;

/**
 * What the gallery's «Групувати за запитом» shows of a generation turn: the request's
 * parameters as sent. `profile` is the request's, or `standard` when it named none; `aspect`
 * is absent when the request named none (the model's default applies); `count` is the number
 * of jobs.
 */
export const TurnSummarySchema = z.object({
  id: TurnIdSchema,
  kind: z.literal('generate'),
  author: AuthorSchema,
  createdAt: TimestampSchema,
  prompt: z.string(),
  /** Absent when the request had none or an empty one. */
  negative: z.string().min(1).optional(),
  profile: ProfileNameSchema,
  model: ModelIdSchema,
  mode: ModeNameSchema,
  aspect: AspectSchema.optional(),
  count: z.int().nonnegative(),
});
/** A generation turn's summary. */
export type TurnSummary = z.infer<typeof TurnSummarySchema>;

/**
 * The slice of a frame a turn's group needs: enough to lay out a tile. A turn lists the frames
 * it made and, for a cache hit, the older frame its job points at (`TurnJobSummary.frameId`).
 */
export const TurnFrameSummarySchema = z.object({
  id: FrameIdSchema,
  status: FrameStatusSchema,
  /** The user's vote on the frame; absent = none. */
  vote: VoteSchema.optional(),
  /** Whether the frame is in «Обране»; absent = not. */
  favorite: z.boolean().optional(),
  /** The user's comment on the frame; `null` when it has none. */
  comment: z.string().nullable(),
  width: z.int().positive(),
  height: z.int().positive(),
  /** The frame can hold transparency: the tile lies on the checkerboard; absent = no. */
  transparent: z.boolean().optional(),
  /** The mode that made the frame (`edit`, `upscale-2048`, `cutout`…): what the tile's badge names. The feed always sets it. */
  mode: ModeNameSchema.optional(),
  /** `Frame.ground` of this frame: what «Вибілити фон» reads; absent = not known (a frame filed before the fact was kept). */
  ground: GroundSchema.optional(),
  /** `Frame.versionCount` of this frame, the card's main; absent = 1. */
  versionCount: z.int().min(2).optional(),
  /** `Frame.cardId` of this frame, when it is not its own card: what routes a job of that card to this tile. Absent = the frame's own id. */
  cardId: CardIdSchema.optional(),
});
/** The slice of a frame a turn's group needs. */
export type TurnFrameSummary = z.infer<typeof TurnFrameSummarySchema>;

/**
 * The slice of a job a turn's group needs: its state and, while it runs, its progress.
 * `frameId` is the frame the job produced (or, when cached, reused); absent until it has one.
 */
export const TurnJobSummarySchema = z.object({
  id: JobIdSchema,
  state: JobStateSchema,
  frameId: FrameIdSchema.optional(),
  progress: JobProgressSchema.optional(),
});
/** The slice of a job a turn's group needs. */
export type TurnJobSummary = z.infer<typeof TurnJobSummarySchema>;

/**
 * An agent's note (`onart post`) as the gallery draws it under its group or on its own: who wrote
 * it and when, the text, and the slice of each frame it names (a thumbnail row; trashed ones too).
 */
export const NoteSummarySchema = z.object({
  id: TurnIdSchema,
  author: AuthorSchema,
  createdAt: TimestampSchema,
  message: z.string().min(1),
  frames: z.array(TurnFrameSummarySchema),
});
/** An agent's note. */
export type NoteSummary = z.infer<typeof NoteSummarySchema>;

/** One generation turn of `turns.list`: the turn, its frames and jobs, and the notes about it (oldest first). */
export const TurnListItemSchema = z.object({
  turn: TurnSummarySchema,
  frames: z.array(TurnFrameSummarySchema),
  jobs: z.array(TurnJobSummarySchema),
  notes: z.array(NoteSummarySchema),
});
/** One generation turn of `turns.list`. */
export type TurnListItem = z.infer<typeof TurnListItemSchema>;

/** A note about no turn: it stands in the feed on its own, at the place its time gives it. */
export const NoteListItemSchema = z.object({ kind: z.literal('note'), note: NoteSummarySchema });
/** A standalone note of `turns.list`. */
export type NoteListItem = z.infer<typeof NoteListItemSchema>;

/** What the gallery's grouped view shows of an import turn: who uploaded, when, and how many frames pass the filters. */
export const ImportSummarySchema = z.object({
  id: TurnIdSchema,
  kind: z.literal('import'),
  author: AuthorSchema,
  createdAt: TimestampSchema,
  count: z.int().nonnegative(),
});
/** An import turn's summary. */
export type ImportSummary = z.infer<typeof ImportSummarySchema>;

/**
 * One import turn of `turns.list`: the pictures one upload added, as a group. Its key is
 * `upload`, not `turn`, so `'turn' in entry` stays true for generation items only.
 */
export const ImportListItemSchema = z.object({
  kind: z.literal('import'),
  upload: ImportSummarySchema,
  frames: z.array(TurnFrameSummarySchema),
});
/** One import turn of `turns.list`. */
export type ImportListItem = z.infer<typeof ImportListItemSchema>;

/**
 * One entry of `turns.list`: a generation turn (it has `turn`), a standalone note (`kind: 'note'`) or an
 * upload of the user's own pictures (`kind: 'import'`).
 */
export const TurnListEntrySchema = z.union([
  TurnListItemSchema,
  NoteListItemSchema,
  ImportListItemSchema,
]);
/** One entry of `turns.list`. */
export type TurnListEntry = z.infer<typeof TurnListEntrySchema>;

/** Output of `turns.list`; `nextCursor` is null on the last page. */
export const TurnListPageSchema = z.object({
  items: z.array(TurnListEntrySchema),
  nextCursor: z.string().nullable(),
});
/** Output of `turns.list`. */
export type TurnListPage = z.infer<typeof TurnListPageSchema>;

/** How many frames one contact sheet takes: more would shrink the cells past use (the grid is bounded by the sheet's side). */
export const SHEET_FRAMES_MAX = 100;

/**
 * Output of `turns.sheet`: the contact sheet itself, composed when asked and kept nowhere by the studio. `png` is
 * the PNG's bytes in base64; the caller stores it where it decides or shows it.
 */
export const TurnSheetSchema = z.object({
  png: z.string().min(1),
  width: z.int().positive(),
  height: z.int().positive(),
  /** How many frames the sheet lays out, once each. */
  frames: z.int().positive(),
});
/** Output of `turns.sheet`. */
export type TurnSheetResult = z.infer<typeof TurnSheetSchema>;

/**
 * Input of `turns.sheet`: a turn (`id`, its active frames in request order) or a chosen list of frames (`frameIds`, in
 * the order given, any project): the sheet is the same, only the frames differ.
 */
export const TurnSheetInputSchema = z.union([
  z.strictObject({ id: TurnIdSchema }),
  z.strictObject({ frameIds: z.array(FrameIdSchema).min(1).max(SHEET_FRAMES_MAX) }),
]);
/** Input of `turns.sheet`. */
export type TurnSheetInput = z.infer<typeof TurnSheetInputSchema>;
