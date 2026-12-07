import { z } from 'zod';

import { base } from './api-base.ts';
import {
  CollectionSchema,
  CollectionsAddInputSchema,
  CollectionsFramesInputSchema,
  CollectionsFramesResultSchema,
  CollectionsListInputSchema,
  CollectionsRenameInputSchema,
} from './collection.ts';
import { CollectionIdSchema } from './ids.ts';

const byId = z.strictObject({ id: CollectionIdSchema });

/**
 * The `collections` group of the API: named selections of frames per workspace, the favourites' mechanic
 * generalised. A collection's frames are listed by `frames.list { collection }`. Every change emits `collection.changed`.
 */
export const collectionsProcedures = {
  /** The collections of a workspace (every workspace when `workspaceId` is absent), in the order they were made, with their counts. Any host. */
  list: base.input(CollectionsListInputSchema).output(z.array(CollectionSchema)),
  /**
   * Adds a collection to a workspace (the first normal one when none is named). `CONFLICT` (`details.reason: 'name-taken'`) for a
   * name the workspace has in any letter case, (`'anonymous'`) for the anonymous session's workspace; `NOT_FOUND` for an unknown workspace.
   */
  add: base.input(CollectionsAddInputSchema).output(CollectionSchema),
  /** Renames a collection; the same name answers it and sends nothing. `NOT_FOUND`; `CONFLICT` (`name-taken`). */
  rename: base.input(CollectionsRenameInputSchema).output(CollectionSchema),
  /** Deletes a collection and its list of frames; the frames stay. `NOT_FOUND` for an unknown collection. */
  delete: base.input(byId).output(byId),
  /**
   * Puts frames into a collection, as the user's selection, apart from his vote and «Обране». A version of a card acts on the card's
   * main, the frame that holds the user's marks; a frame already in is left alone. `NOT_FOUND` for an unknown collection or frame
   * (nothing changes then); `INVALID_INPUT` for a frame deleted for good; `CONFLICT` (`'anonymous'`) for a frame of the anonymous session.
   */
  put: base.input(CollectionsFramesInputSchema).output(CollectionsFramesResultSchema),
  /** Takes frames out of a collection (the same resolution to a card's main); a frame that is not in it is left alone. `NOT_FOUND`. */
  take: base.input(CollectionsFramesInputSchema).output(CollectionsFramesResultSchema),
};
