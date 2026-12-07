import { AppError, pathPairFromWindows, WorkspaceSchema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';
import { inTransaction } from './transaction.ts';

import type { WorkspaceRepository } from '@onart/core';
import type { Workspace } from '@onart/contracts';
import type { DatabaseSync } from 'node:sqlite';

const WorkspaceRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.string(),
  position: z.number(),
  created_at: z.string(),
  icon: z.string().nullable(),
  color: z.string().nullable(),
  folder: z.string().nullable(),
  storage_root: z.string().nullable(),
});

const COLUMNS = 'id, name, kind, position, created_at, icon, color, folder, storage_root';

/** A row as a `Workspace`, checked against the contract on read. */
const toWorkspace = (row: unknown): Workspace => {
  const parsed = WorkspaceRowSchema.parse(row);
  return WorkspaceSchema.parse({
    id: parsed.id,
    name: parsed.name,
    kind: parsed.kind,
    position: parsed.position,
    createdAt: parsed.created_at,
    icon: parsed.icon,
    color: parsed.color,
    folder: parsed.folder,
    storageRoot: parsed.storage_root === null ? null : pathPairFromWindows(parsed.storage_root),
  });
};

const notFound = (id: string): AppError =>
  new AppError('NOT_FOUND', `No workspace ${id}`, { details: { id } });

/**
 * What a workspace takes with it when it goes (`?` is its id), in foreign-key order: its collections with their lists of frames
 * and the notes of its board; the notes of a project that moved out went with the project.
 */
const WORKSPACE_ROWS = [
  'DELETE FROM collection_frames WHERE collection_id IN (SELECT id FROM collections WHERE workspace_id = ?)',
  'DELETE FROM collections WHERE workspace_id = ?',
  'DELETE FROM board_notes WHERE workspace_id = ?',
] as const;

/** `WorkspaceRepository.setPositions`: every place in one transaction, so a place for an unknown workspace changes none. */
const writePlaces = (db: DatabaseSync): WorkspaceRepository['setPositions'] => {
  const place = db.prepare('UPDATE workspaces SET position = ? WHERE id = ?');
  return (places) => {
    inTransaction(db, () => {
      for (const one of places) {
        if (Number(place.run(one.position, one.id).changes) === 0) {
          throw notFound(one.id);
        }
      }
    });
  };
};

/** core's `WorkspaceRepository` over the `workspaces` table (migrations 016, 018, 020, 021). */
export const makeSqliteWorkspaces = (db: DatabaseSync): WorkspaceRepository => {
  // the user's own order runs from the highest position (migration 030)
  const list = db.prepare(`SELECT ${COLUMNS} FROM workspaces ORDER BY position DESC, rowid`);
  const byId = db.prepare(`SELECT ${COLUMNS} FROM workspaces WHERE id = ?`);
  const insert = db.prepare(
    `INSERT INTO workspaces (${COLUMNS}) VALUES (:id, :name, :kind, :position, :createdAt, :icon, :color, :folder, :storageRoot)`,
  );
  const rename = db.prepare('UPDATE workspaces SET name = ? WHERE id = ?');
  const setLook = db.prepare('UPDATE workspaces SET icon = ?, color = ? WHERE id = ?');
  const setFolder = db.prepare('UPDATE workspaces SET folder = ? WHERE id = ?');
  const setStorage = db.prepare('UPDATE workspaces SET storage_root = ? WHERE id = ?');
  const remove = db.prepare('DELETE FROM workspaces WHERE id = ?');
  const dropOwn = WORKSPACE_ROWS.map((sql) => db.prepare(sql));
  return {
    list: () => list.all().map(toWorkspace),
    setPositions: writePlaces(db),
    findById: (id) => {
      const row = byId.get(id);
      return row === undefined ? undefined : toWorkspace(row);
    },
    insert: (workspace) => {
      writeOrThrow(
        () => {
          insert.run({
            id: workspace.id,
            name: workspace.name,
            kind: workspace.kind ?? 'normal',
            position: workspace.position,
            createdAt: workspace.createdAt,
            icon: workspace.icon,
            color: workspace.color,
            folder: workspace.folder,
            storageRoot: workspace.storageRoot?.win ?? null,
          });
        },
        `A workspace "${workspace.name}" already exists`,
        { id: workspace.id },
      );
    },
    rename: (id, name) => {
      if (Number(rename.run(name, id).changes) === 0) {
        throw notFound(id);
      }
    },
    setLook: (id, look) => {
      if (Number(setLook.run(look.icon, look.color, id).changes) === 0) {
        throw notFound(id);
      }
    },
    setFolder: (id, folder) => {
      if (Number(setFolder.run(folder, id).changes) === 0) {
        throw notFound(id);
      }
    },
    setStorage: (id, root) => {
      if (Number(setStorage.run(root?.win ?? null, id).changes) === 0) {
        throw notFound(id);
      }
    },
    remove: (id) => {
      let changes = 0;
      writeOrThrow(
        () => {
          inTransaction(db, () => {
            dropOwn.forEach((statement) => statement.run(id));
            changes = Number(remove.run(id).changes);
          });
        },
        `Workspace ${id} could not be removed`,
        { id },
      );
      if (changes === 0) {
        throw notFound(id);
      }
    },
  };
};
