import { z } from 'zod';

import { MAX_FRAMES_PER_CALL } from './frame.ts';
import { CollectionIdSchema, FrameIdSchema, TimestampSchema, WorkspaceIdSchema } from './ids.ts';

/** The longest collection name. */
export const COLLECTION_NAME_MAX = 40;

/** A collection's name: trimmed, 1 to {@link COLLECTION_NAME_MAX} characters; unique in its workspace in any letter case. */
export const CollectionNameSchema = z.string().trim().min(1).max(COLLECTION_NAME_MAX);

/**
 * A collection: a named selection of frames of one workspace, kept for reuse across its projects (the user's
 * approved people, objects and styles). `count` is how many of its frames are active now (the ones its view shows).
 */
export const CollectionSchema = z.object({
  id: CollectionIdSchema,
  workspaceId: WorkspaceIdSchema,
  name: CollectionNameSchema,
  count: z.int().nonnegative(),
  createdAt: TimestampSchema,
});
/** A collection. */
export type Collection = z.infer<typeof CollectionSchema>;

/** Input of `collections.list`: the collections of one workspace, or of every workspace when `workspaceId` is absent. */
export const CollectionsListInputSchema = z.strictObject({
  workspaceId: WorkspaceIdSchema.optional(),
});
/** Input of `collections.list`. */
export type CollectionsListInput = z.infer<typeof CollectionsListInputSchema>;

/** Input of `collections.add`: a name, and the workspace it belongs to (the first normal one when absent). */
export const CollectionsAddInputSchema = z.strictObject({
  name: CollectionNameSchema,
  workspaceId: WorkspaceIdSchema.optional(),
});
/** Input of `collections.add`. */
export type CollectionsAddInput = z.infer<typeof CollectionsAddInputSchema>;

/** Input of `collections.rename`. */
export const CollectionsRenameInputSchema = z.strictObject({
  id: CollectionIdSchema,
  name: CollectionNameSchema,
});
/** Input of `collections.rename`. */
export type CollectionsRenameInput = z.infer<typeof CollectionsRenameInputSchema>;

/** Input of `collections.put` and `collections.take`: the frames to put into the collection or take out of it. */
export const CollectionsFramesInputSchema = z.strictObject({
  id: CollectionIdSchema,
  frameIds: z.array(FrameIdSchema).min(1).max(MAX_FRAMES_PER_CALL),
});
/** Input of `collections.put` and `collections.take`. */
export type CollectionsFramesInput = z.infer<typeof CollectionsFramesInputSchema>;

/**
 * Output of `collections.put` and `collections.take`: the collection as it is now, and the ids of the frames that changed
 * (a card's main, which holds the membership; a frame already in or already out is left out).
 */
export const CollectionsFramesResultSchema = z.object({
  collection: CollectionSchema,
  changed: z.array(FrameIdSchema),
});
/** Output of `collections.put` and `collections.take`. */
export type CollectionsFramesResult = z.infer<typeof CollectionsFramesResultSchema>;

/** Data of a `collection.changed` event: the collection that was added, renamed, deleted or had frames put in or taken out. */
export const CollectionChangeSchema = z.object({ id: CollectionIdSchema });
/** Data of a `collection.changed` event. */
export type CollectionChange = z.infer<typeof CollectionChangeSchema>;
