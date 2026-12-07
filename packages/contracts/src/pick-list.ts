import { z } from 'zod';

import { FrameStatusSchema } from './frame.ts';
import { FrameIdSchema, ProjectIdSchema, SlugSchema, TurnIdSchema } from './ids.ts';
import { PathPairSchema } from './paths.ts';
import { PickChangeSchema, VoteSchema } from './pick.ts';

/** The most journal entries one `picks.list` call returns. */
export const MAX_PICKS_PER_CALL = 500;

/**
 * A frame as an agent reads it in `onart picks` and `onart post`: its name, the turn it belongs to,
 * the user's vote and comment, and where the image is (`path`, both forms).
 */
export const PickFrameSchema = z.object({
  id: FrameIdSchema,
  /** The file name without its extension, unique within the thread. */
  name: z.string().min(1),
  turnId: TurnIdSchema,
  /** The user's vote; absent = none. */
  vote: VoteSchema.optional(),
  status: FrameStatusSchema,
  comment: z.string().nullable(),
  path: PathPairSchema,
});
/** A frame as an agent reads it. */
export type PickFrame = z.infer<typeof PickFrameSchema>;

/** A journal entry with the frame it is about, as it is now. */
export const PickEntrySchema = PickChangeSchema.extend({ frame: PickFrameSchema });
/** A journal entry with its frame. */
export type PickEntry = z.infer<typeof PickEntrySchema>;

/**
 * Input of `picks.list`: a project, optionally one thread (by slug), the entries after
 * `sinceSeq` (all when absent) and at most `limit` of them (500). A `sinceSeq` past the newest
 * entry returns no changes and the newest `lastSeq`.
 */
export const PicksListInputSchema = z.strictObject({
  projectId: ProjectIdSchema,
  thread: SlugSchema.optional(),
  sinceSeq: z.int().nonnegative().optional(),
  limit: z.int().positive().max(MAX_PICKS_PER_CALL).optional(),
});
/** Input of `picks.list`. */
export type PicksListInput = z.infer<typeof PicksListInputSchema>;

/**
 * Output of `picks.list`. `changes` are the journal entries after `sinceSeq`, oldest first.
 * `lastSeq` is the cursor for the next call: the last change's `seq` when `more` is true,
 * otherwise the newest journal `seq` of the project or thread (0 when it has none). `current`
 * holds the frames of the project or thread that are liked, disliked or commented right now.
 */
export const PicksListResultSchema = z.object({
  lastSeq: z.int().nonnegative(),
  more: z.boolean(),
  changes: z.array(PickEntrySchema),
  current: z.array(PickFrameSchema),
});
/** Output of `picks.list`. */
export type PicksListResult = z.infer<typeof PicksListResultSchema>;
