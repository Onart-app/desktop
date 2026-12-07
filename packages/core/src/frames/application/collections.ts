import { AppError, sameName } from '@onart/contracts';

import { conflictRefusal } from '../../system/index.ts';
import { defaultWorkspaceOf, requireWorkspace } from '../../projects/index.ts';
import { markedIds, refuseInSession } from './frame-lookup.ts';

import type { EventBus } from '../../events/index.ts';
import type { ProjectRepository, WorkspaceRepository } from '../../projects/index.ts';
import type { Clock, IdGen } from '../../system/index.ts';
import type { CollectionRepository, FrameRepository } from './ports.ts';
import type {
  Collection,
  CollectionId,
  CollectionsAddInput,
  CollectionsFramesInput,
  CollectionsFramesResult,
  CollectionsListInput,
  CollectionsRenameInput,
} from '@onart/contracts';

/** What the collection use cases need. */
export interface CollectionDeps {
  collections: CollectionRepository;
  /** Resolves a version to its card's main, and refuses a purged frame or one of the anonymous session. */
  frames: FrameRepository;
  projects: Pick<ProjectRepository, 'findById'>;
  workspaces: WorkspaceRepository;
  ids: IdGen;
  clock: Clock;
  /** Gets `collection.changed` after every change. */
  bus: EventBus;
}

/** Answers `collections.list`. */
export type ListCollections = (input: CollectionsListInput) => Promise<Collection[]>;
/** Answers `collections.add`. */
export type AddCollection = (input: CollectionsAddInput) => Promise<Collection>;
/** Answers `collections.rename`. */
export type RenameCollection = (input: CollectionsRenameInput) => Promise<Collection>;
/** Answers `collections.delete`. */
export type DeleteCollection = (input: { id: CollectionId }) => Promise<{ id: CollectionId }>;
/** Answers `collections.put` and `collections.take`. */
export type ChangeCollectionFrames = (
  input: CollectionsFramesInput,
) => Promise<CollectionsFramesResult>;

const changed = (bus: EventBus, id: CollectionId): void => {
  bus.publish({ type: 'collection.changed', data: { id } });
};

/**
 * The collection `id`.
 * @throws {AppError} `NOT_FOUND` for an unknown collection.
 */
const need = (collections: CollectionRepository, id: CollectionId): Collection => {
  const found = collections.findById(id);
  if (found === undefined) {
    throw new AppError('NOT_FOUND', `No collection ${id}`, { details: { id } });
  }
  return found;
};

/**
 * Refuses a name another collection of the workspace has.
 * @throws {AppError} `CONFLICT` (`name-taken`), in any letter case.
 */
const assertNameFree = (
  collections: CollectionRepository,
  { workspaceId, id, name }: Pick<Collection, 'workspaceId' | 'name'> & { id?: CollectionId },
): void => {
  const taken = collections
    .list(workspaceId)
    .some((other) => other.id !== id && sameName(other.name, name));
  if (taken) {
    throw conflictRefusal('name-taken', `A collection named "${name}" already exists here`);
  }
};

/**
 * Builds `collections.list`: the collections of a workspace (the anonymous session has none) or of every workspace, in the
 * order they were made.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace.
 */
export const makeListCollections =
  ({
    collections,
    workspaces,
  }: Pick<CollectionDeps, 'collections' | 'workspaces'>): ListCollections =>
  ({ workspaceId }) =>
    Promise.try(() => {
      if (workspaceId !== undefined) {
        requireWorkspace(workspaces, workspaceId);
      }
      return collections.list(workspaceId);
    });

/**
 * Builds `collections.add`: an empty collection in the workspace named, else in the first normal one.
 * @throws {AppError} `NOT_FOUND` for an unknown workspace; `CONFLICT` (`anonymous`: the session keeps no collection, `name-taken`).
 */
export const makeAddCollection =
  ({ collections, workspaces, ids, clock, bus }: CollectionDeps): AddCollection =>
  ({ name, workspaceId }) =>
    Promise.try(() => {
      const workspace =
        workspaceId === undefined
          ? defaultWorkspaceOf(workspaces)
          : requireWorkspace(workspaces, workspaceId);
      if (workspace.kind === 'anonymous') {
        throw conflictRefusal('anonymous', 'The anonymous session keeps no collection');
      }
      assertNameFree(collections, { workspaceId: workspace.id, name });
      const collection = {
        id: ids.next('collection'),
        workspaceId: workspace.id,
        name,
        createdAt: clock.now().toISOString(),
      };
      collections.insert(collection);
      changed(bus, collection.id);
      return { ...collection, count: 0 };
    });

/**
 * Builds `collections.rename`; the same name answers the collection and sends nothing.
 * @throws {AppError} `NOT_FOUND` for an unknown collection; `CONFLICT` (`name-taken`).
 */
export const makeRenameCollection =
  ({ collections, bus }: Pick<CollectionDeps, 'collections' | 'bus'>): RenameCollection =>
  ({ id, name }) =>
    Promise.try(() => {
      const collection = need(collections, id);
      if (collection.name === name) {
        return collection;
      }
      assertNameFree(collections, { workspaceId: collection.workspaceId, id, name });
      collections.rename(id, name);
      changed(bus, id);
      return { ...collection, name };
    });

/**
 * Builds `collections.delete`: the collection and its list of frames go, the frames stay.
 * @throws {AppError} `NOT_FOUND` for an unknown collection.
 */
export const makeDeleteCollection =
  ({ collections, bus }: Pick<CollectionDeps, 'collections' | 'bus'>): DeleteCollection =>
  ({ id }) =>
    Promise.try(() => {
      need(collections, id);
      collections.remove(id);
      changed(bus, id);
      return { id };
    });

/**
 * The body of `collections.put` and `collections.take`, the favourites' mechanic (`frames.favorite`) over a named list: every id is
 * checked first (nothing changes on a refusal), a version acts on its card's main, and a call that changes nothing sends nothing.
 * Not a pick, so nothing is journaled. A frame in the trash may be put in (it is listed again when restored); `put` refuses one
 * deleted for good. Needs no frame lock: it writes no file, and one synchronous repository call cannot interleave with a purge.
 */
const makeChangeFrames =
  (deps: CollectionDeps, change: 'put' | 'take'): ChangeCollectionFrames =>
  ({ id, frameIds }) =>
    Promise.try(() => {
      const { collections, frames, bus } = deps;
      need(collections, id);
      refuseInSession(deps, frameIds);
      const marked = markedIds(frames, frameIds);
      if (change === 'put') {
        const purged = marked.find((one) => frames.findById(one)?.status === 'purged');
        if (purged !== undefined) {
          throw new AppError('INVALID_INPUT', `Frame ${purged} was deleted for good`, {
            details: { id: purged, status: 'purged' },
          });
        }
      }
      const moved = change === 'put' ? collections.put(id, marked) : collections.take(id, marked);
      if (moved.length > 0) {
        changed(bus, id);
      }
      return { collection: need(collections, id), changed: moved };
    });

/**
 * Builds `collections.put`: frames into a collection (a version acts on its card's main).
 * @throws {AppError} `NOT_FOUND` for an unknown collection or frame; `INVALID_INPUT` for a purged frame; `CONFLICT` (`anonymous`).
 */
export const makePutInCollection = (deps: CollectionDeps): ChangeCollectionFrames =>
  makeChangeFrames(deps, 'put');

/**
 * Builds `collections.take`: frames out of a collection.
 * @throws {AppError} `NOT_FOUND` for an unknown collection or frame; `CONFLICT` (`anonymous`).
 */
export const makeTakeFromCollection = (deps: CollectionDeps): ChangeCollectionFrames =>
  makeChangeFrames(deps, 'take');
