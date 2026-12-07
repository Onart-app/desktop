import { z } from 'zod';

import { FrameIdSchema, ThreadIdSchema, TimestampSchema } from './ids.ts';
import { AuthorSchema } from './request.ts';

/**
 * The user's vote on a frame: `like` or `dislike`, one at a time. A frame with no vote has no `vote`
 * field; a dislike hides it from the gallery's default view, it deletes nothing.
 */
export const VoteSchema = z.enum(['like', 'dislike']);
/** A vote on a frame. */
export type Vote = z.infer<typeof VoteSchema>;

/**
 * The three buckets a frame falls into by its vote: `none` (no vote), `like` or `dislike`. A vote filter is a non-empty
 * set of them.
 */
export type VoteBucket = 'none' | Vote;

/**
 * What `frames.list` keeps by vote, as the set of buckets it lists (every other set of three is "absent", every frame):
 * `unvoted` the frames with no vote, `like`, `dislike`, `not-dislike` (no vote or liked), `not-like` (no vote or disliked)
 * and `voted` (liked or disliked). Absent = every frame.
 */
export const VoteFilterSchema = z.enum([
  'unvoted',
  'like',
  'dislike',
  'not-dislike',
  'not-like',
  'voted',
]);
/** A vote filter of `frames.list`. */
export type VoteFilter = z.infer<typeof VoteFilterSchema>;

/** The buckets each vote filter lists: the one table `passesVote`, the studio's SQL and the gallery's bar read. */
export const VOTE_FILTER_BUCKETS: Readonly<Record<VoteFilter, readonly VoteBucket[]>> = {
  unvoted: ['none'],
  like: ['like'],
  dislike: ['dislike'],
  'not-dislike': ['none', 'like'],
  'not-like': ['none', 'dislike'],
  voted: ['like', 'dislike'],
};

/**
 * Whether a frame with `vote` stays in a list asked with `filter` (`frames.list`'s `vote`): no filter keeps every frame,
 * otherwise the frame's bucket must be one the filter lists (`VOTE_FILTER_BUCKETS`). The one rule the studio's SQL, the
 * cached lists, the grouped gallery and the fakes share.
 */
export function passesVote(vote: Vote | undefined, filter: VoteFilter | undefined): boolean {
  return filter === undefined || VOTE_FILTER_BUCKETS[filter].includes(vote ?? 'none');
}

/**
 * Whether a frame with `favorite` (absent = not a favourite) stays in a list asked with `filter` (`frames.list`'s
 * `favorite`): no filter keeps every frame, `true` the favourites, `false` the rest. The one rule the cached lists and the
 * fakes share with the studio's SQL.
 */
export function passesFavorite(
  favorite: boolean | undefined,
  filter: boolean | undefined,
): boolean {
  return filter === undefined || (favorite === true) === filter;
}

/** The user's choice on a frame: vote, comment, tags. */
export const PickSchema = z.object({
  frameId: FrameIdSchema,
  vote: VoteSchema.nullable(),
  comment: z.string().nullable(),
  tags: z.array(z.string().min(1)),
  updatedAt: TimestampSchema,
});
/** The current choice on a frame. */
export type Pick = z.infer<typeof PickSchema>;

/** The longest comment on a frame, in characters, counted after trimming. */
export const COMMENT_MAX_LENGTH = 1000;

/**
 * A comment as the API takes it: trimmed (the parse does it) and at most `COMMENT_MAX_LENGTH`
 * characters. An empty text is not a comment: core stores it as no comment (`null`).
 */
export const CommentSchema = z.string().trim().max(COMMENT_MAX_LENGTH);

/**
 * What the pick journal records about a frame: a `like`, a `dislike` or the vote cleared (`clear`), a move to the trash
 * or back, a comment, and `purge`: its files were deleted for good (the user's own action, so the entry's
 * author is `user`).
 */
export const PICK_ACTIONS = [
  'like',
  'dislike',
  'clear',
  'trash',
  'restore',
  'comment',
  'purge',
] as const;

/** One kind of journal entry. */
export const PickActionSchema = z.enum(PICK_ACTIONS);
/** One kind of journal entry. */
export type PickAction = z.infer<typeof PickActionSchema>;

/**
 * One entry of the append-only pick journal (also the data of a `pick.changed` event): who did
 * what to a frame and when. `comment` is set only on a `comment` entry: the new text, or `null`
 * when the comment was deleted. Agents read the journal by sequence number (`picks.list`).
 */
export const PickChangeSchema = z.object({
  /** Monotonic journal sequence. */
  seq: z.int().positive(),
  frameId: FrameIdSchema,
  threadId: ThreadIdSchema,
  action: PickActionSchema,
  author: AuthorSchema,
  at: TimestampSchema,
  comment: z.string().nullable().optional(),
});
/** One entry of the pick journal. */
export type PickChange = z.infer<typeof PickChangeSchema>;
