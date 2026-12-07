import { AppError, CollectionSchema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';
import { inTransaction } from './transaction.ts';

import type { Collection, CollectionId } from '@onart/contracts';
import type { CollectionRepository } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const CollectionRowSchema = z.object({
  id: z.string(),
  workspace_id: z.string(),
  name: z.string(),
  created_at: z.string(),
  count: z.number(),
});

/** The columns of a collection and its count of active frames (the ones its view shows). */
const SELECT = `SELECT c.id, c.workspace_id, c.name, c.created_at,
    (SELECT COUNT(*) FROM collection_frames m JOIN frames f ON f.id = m.frame_id
       WHERE m.collection_id = c.id AND f.status = 'active') AS count
  FROM collections c`;

/** A row as a `Collection`, checked against the contract on read. */
const toCollection = (row: unknown): Collection => {
  const parsed = CollectionRowSchema.parse(row);
  return CollectionSchema.parse({
    id: parsed.id,
    workspaceId: parsed.workspace_id,
    name: parsed.name,
    count: parsed.count,
    createdAt: parsed.created_at,
  });
};

const nameTaken = (name: string): string => `A collection named "${name}" already exists here`;

/**
 * core's `CollectionRepository` over `collections` and `collection_frames` (migration 026). A collection leaves with its list of
 * frames in one transaction, never a frame; the other ends of a membership (a purge, a project's or a workspace's removal) are
 * written where those rows go (`frame-repository.ts`, `project-repository.ts`, `workspace-repository.ts`).
 */
export const makeSqliteCollections = (db: DatabaseSync): CollectionRepository => {
  const all = db.prepare(`${SELECT} ORDER BY c.rowid`);
  const ofWorkspace = db.prepare(`${SELECT} WHERE c.workspace_id = ? ORDER BY c.rowid`);
  const byId = db.prepare(`${SELECT} WHERE c.id = ?`);
  const insert = db.prepare(
    'INSERT INTO collections (id, workspace_id, name, created_at) VALUES (:id, :workspaceId, :name, :createdAt)',
  );
  const rename = db.prepare('UPDATE collections SET name = ? WHERE id = ?');
  const dropFrames = db.prepare('DELETE FROM collection_frames WHERE collection_id = ?');
  const dropOne = db.prepare('DELETE FROM collections WHERE id = ?');
  const has = db.prepare(
    'SELECT 1 AS held FROM collection_frames WHERE collection_id = ? AND frame_id = ?',
  );
  const add = db.prepare('INSERT INTO collection_frames (collection_id, frame_id) VALUES (?, ?)');
  const drop = db.prepare('DELETE FROM collection_frames WHERE collection_id = ? AND frame_id = ?');
  const notFound = (id: CollectionId): AppError =>
    new AppError('NOT_FOUND', `No collection ${id}`, { details: { id } });
  return {
    list: (workspaceId) =>
      (workspaceId === undefined ? all.all() : ofWorkspace.all(workspaceId)).map(toCollection),
    findById: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toCollection(row);
    },
    insert: (collection) => {
      writeOrThrow(
        () => {
          insert.run({
            id: collection.id,
            workspaceId: collection.workspaceId,
            name: collection.name,
            createdAt: collection.createdAt,
          });
        },
        nameTaken(collection.name),
        { id: collection.id },
      );
    },
    rename: (id, name) => {
      let changes = 0;
      writeOrThrow(
        () => {
          changes = Number(rename.run(name, id).changes);
        },
        nameTaken(name),
        { id },
      );
      if (changes === 0) {
        throw notFound(id);
      }
    },
    remove: (id) => {
      inTransaction(db, () => {
        dropFrames.run(id);
        if (Number(dropOne.run(id).changes) === 0) {
          throw notFound(id);
        }
      });
    },
    put: (id, frameIds) =>
      inTransaction(db, () =>
        frameIds.filter((frameId) => {
          if (has.get(id, frameId) !== undefined) {
            return false;
          }
          add.run(id, frameId);
          return true;
        }),
      ),
    take: (id, frameIds) =>
      inTransaction(db, () =>
        frameIds.filter((frameId) => Number(drop.run(id, frameId).changes) > 0),
      ),
  };
};
