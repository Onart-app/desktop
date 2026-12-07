import { ProjectIdSchema } from '@onart/contracts';
import { z } from 'zod';

import type { ProjectId } from '@onart/contracts';
import type { ProjectActivity } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const TurnRowSchema = z.object({ project_id: ProjectIdSchema, newest: z.string() });
const FrameRowSchema = z.object({ project_id: ProjectIdSchema, n: z.number() });
const CountRowSchema = z.object({ n: z.number() });

/**
 * core's `ProjectActivity` over `turns` and `frames`: the newest turn per project (the index
 * `turns_by_project`) and the count of active tiles per project (the gallery's default view: one per card, its main),
 * merged. Two grouped reads, no per-project query. `activeFrames` counts one project's active rows, disliked ones and the
 * versions of a card too, `trashedFrames` its trashed rows: what a delete dialog says goes.
 */
export const makeSqliteProjectActivity = (db: DatabaseSync): ProjectActivity => {
  const turns = db.prepare(
    'SELECT project_id, MAX(created_at) AS newest FROM turns GROUP BY project_id',
  );
  const frames = db.prepare(
    "SELECT project_id, COUNT(*) AS n FROM frames WHERE status = 'active' AND is_main = 1 GROUP BY project_id",
  );
  const active = db.prepare(
    "SELECT COUNT(*) AS n FROM frames WHERE project_id = ? AND status = 'active'",
  );
  const trashed = db.prepare(
    "SELECT COUNT(*) AS n FROM frames WHERE project_id = ? AND status = 'trashed'",
  );
  return {
    activeFrames: (projectId) => CountRowSchema.parse(active.get(projectId)).n,
    trashedFrames: (projectId) => CountRowSchema.parse(trashed.get(projectId)).n,
    read: () => {
      const map = new Map<ProjectId, { activeAt?: string; frames: number }>();
      for (const raw of turns.all()) {
        const row = TurnRowSchema.parse(raw);
        map.set(row.project_id, { activeAt: row.newest, frames: 0 });
      }
      for (const raw of frames.all()) {
        const row = FrameRowSchema.parse(raw);
        map.set(row.project_id, { ...map.get(row.project_id), frames: row.n });
      }
      return map;
    },
  };
};
