import { ThreadSchema } from '@onart/contracts';
import { z } from 'zod';

import { writeOrThrow } from './sqlite-errors.ts';

import type { ThreadRepository } from '@onart/core';
import type { Thread } from '@onart/contracts';
import type { DatabaseSync } from 'node:sqlite';

const ThreadRowSchema = z.object({
  id: z.string(),
  project_id: z.string(),
  slug: z.string(),
  created_at: z.string(),
});

const COLUMNS = 'id, project_id, slug, created_at';

/** A row as a `Thread`, checked against the contract on read. */
const toThread = (row: unknown): Thread => {
  const parsed = ThreadRowSchema.parse(row);
  return ThreadSchema.parse({
    id: parsed.id,
    projectId: parsed.project_id,
    slug: parsed.slug,
    createdAt: parsed.created_at,
  });
};

/** core's `ThreadRepository` over the `threads` table (migration 002). */
export const makeSqliteThreads = (db: DatabaseSync): ThreadRepository => {
  const byId = db.prepare(`SELECT ${COLUMNS} FROM threads WHERE id = ?`);
  const bySlug = db.prepare(`SELECT ${COLUMNS} FROM threads WHERE project_id = ? AND slug = ?`);
  const insert = db.prepare(
    `INSERT INTO threads (${COLUMNS}) VALUES (:id, :projectId, :slug, :createdAt)`,
  );
  const one = (row: unknown): Thread | undefined => (row === undefined ? undefined : toThread(row));
  return {
    findById: (id) => one(byId.get(id)),
    findBySlug: (projectId, slug) => one(bySlug.get(projectId, slug)),
    insert: (thread) => {
      writeOrThrow(
        () => {
          insert.run({
            id: thread.id,
            projectId: thread.projectId,
            slug: thread.slug,
            createdAt: thread.createdAt,
          });
        },
        `Thread "${thread.slug}" already exists in project ${thread.projectId}`,
        { projectId: thread.projectId, slug: thread.slug },
      );
    },
  };
};
