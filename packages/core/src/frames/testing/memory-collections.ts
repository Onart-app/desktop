import { AppError } from '@onart/contracts';

import type { CollectionRepository } from '../application/ports.ts';
import type { MemberSets } from './frame-rows.ts';
import type { Collection, CollectionId, Frame } from '@onart/contracts';

/**
 * An in-memory `CollectionRepository` over the frames fake's `members` (the table `collection_frames`) and `rows` (a collection's
 * count is its active frames): the same names, order and refusals as the SQLite one.
 */
export const makeMemoryCollections = (frames: {
  readonly rows: readonly Frame[];
  readonly members: MemberSets;
}): CollectionRepository & { readonly stored: Map<CollectionId, Omit<Collection, 'count'>> } => {
  const stored = new Map<CollectionId, Omit<Collection, 'count'>>();
  const read = (one: Omit<Collection, 'count'>): Collection => ({
    ...one,
    count: frames.rows.filter(
      (row) => row.status === 'active' && frames.members.get(one.id)?.has(row.id) === true,
    ).length,
  });
  const need = (id: CollectionId): Omit<Collection, 'count'> => {
    const found = stored.get(id);
    if (found === undefined) {
      throw new AppError('NOT_FOUND', `No collection ${id}`, { details: { id } });
    }
    return found;
  };
  const nameTaken = (workspaceId: string, name: string): boolean =>
    [...stored.values()].some((one) => one.workspaceId === workspaceId && one.name === name);
  return {
    stored,
    list: (workspaceId) =>
      [...stored.values()]
        .filter((one) => workspaceId === undefined || one.workspaceId === workspaceId)
        .map(read),
    findById: (id) => {
      const found = stored.get(id);
      return found === undefined ? undefined : read(found);
    },
    insert: (collection) => {
      if (nameTaken(collection.workspaceId, collection.name)) {
        throw new AppError('CONFLICT', `A collection "${collection.name}" exists`);
      }
      stored.set(collection.id, collection);
      frames.members.set(collection.id, new Set());
    },
    rename: (id, name) => {
      const found = need(id);
      if (nameTaken(found.workspaceId, name)) {
        throw new AppError('CONFLICT', `A collection "${name}" exists`);
      }
      stored.set(id, { ...found, name });
    },
    remove: (id) => {
      need(id);
      stored.delete(id);
      frames.members.delete(id);
    },
    put: (id, frameIds) => {
      need(id);
      const set = frames.members.get(id) ?? new Set();
      const added = frameIds.filter((frame) => !set.has(frame));
      for (const frame of added) {
        set.add(frame);
      }
      frames.members.set(id, set);
      return added;
    },
    take: (id, frameIds) => {
      need(id);
      const set = frames.members.get(id) ?? new Set();
      return frameIds.filter((frame) => set.delete(frame));
    },
  };
};
