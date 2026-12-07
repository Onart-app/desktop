import {
  makeAddCollection,
  makeDeleteCollection,
  makeListCollections,
  makePutInCollection,
  makeRenameCollection,
  makeTakeFromCollection,
} from '@onart/core';
import { randomIds, systemClock } from '@onart/infra';

import type {
  AddCollection,
  ChangeCollectionFrames,
  CollectionDeps,
  DeleteCollection,
  ListCollections,
  RenameCollection,
} from '@onart/core';

/** The router's collection use cases: the user's named selections of frames, per workspace. */
export interface CollectionRoutes {
  listCollections: ListCollections;
  addCollection: AddCollection;
  renameCollection: RenameCollection;
  deleteCollection: DeleteCollection;
  putInCollection: ChangeCollectionFrames;
  takeFromCollection: ChangeCollectionFrames;
}

/**
 * Wires the collection use cases over the stores. They write no file, so no frame lock and no gallery-move guard: a membership is
 * a row of `studio.db` keyed by the frame's id, which a move of the gallery never changes. Every change publishes `collection.changed`.
 */
export const buildCollections = (
  context: Pick<CollectionDeps, 'collections' | 'frames' | 'projects' | 'workspaces' | 'bus'>,
): CollectionRoutes => {
  const deps: CollectionDeps = { ...context, ids: randomIds, clock: systemClock };
  return {
    listCollections: makeListCollections(deps),
    addCollection: makeAddCollection(deps),
    renameCollection: makeRenameCollection(deps),
    deleteCollection: makeDeleteCollection(deps),
    putInCollection: makePutInCollection(deps),
    takeFromCollection: makeTakeFromCollection(deps),
  };
};
