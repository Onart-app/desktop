import { perDatabase } from './per-database.ts';

import type { EventPlace, EventPlaces } from '@onart/core';
import type { DatabaseSync } from 'node:sqlite';

const SELECT =
  'SELECT p.workspace_id AS workspace_id, w.kind AS kind FROM projects p JOIN workspaces w ON w.id = p.workspace_id';

/** The lookups over one database: the workspace of the project a project, thread, frame, job or turn belongs to, by one indexed read each. */
const placesOver = (db: DatabaseSync): EventPlaces => {
  const place = (sql: string) => {
    const statement = db.prepare(sql);
    return (key: string): EventPlace | undefined => {
      const row = statement.get(key);
      return row === undefined
        ? undefined
        : {
            workspaceId: row.workspace_id as EventPlace['workspaceId'],
            anonymous: row.kind === 'anonymous',
          };
    };
  };
  return {
    project: place(`${SELECT} WHERE p.id = ?`),
    thread: place(`${SELECT} JOIN threads t ON t.project_id = p.id WHERE t.id = ?`),
    frame: place(`${SELECT} JOIN frames f ON f.project_id = p.id WHERE f.id = ?`),
    job: place(`${SELECT} JOIN jobs j ON j.project_id = p.id WHERE j.id = ?`),
    turn: place(`${SELECT} JOIN turns t ON t.project_id = p.id WHERE t.id = ?`),
  };
};

/**
 * Builds the lookups that place the rows an event names (core's `eventWorkspaceOf` holds the rule). The anonymous session's
 * database, while it is open, is asked first: a row is in one of the two, and the session's ids are in no other.
 */
export const makeEventPlaces = (
  db: DatabaseSync,
  session: () => DatabaseSync | undefined,
): EventPlaces => {
  const over = perDatabase(placesOver);
  const studio = over(db);
  const lookup =
    <Id extends string>(kind: (places: EventPlaces) => (id: Id) => EventPlace | undefined) =>
    (id: Id): EventPlace | undefined => {
      const live = session();
      return (live === undefined ? undefined : kind(over(live))(id)) ?? kind(studio)(id);
    };
  return {
    project: lookup((places) => (id) => places.project(id)),
    thread: lookup((places) => (id) => places.thread(id)),
    frame: lookup((places) => (id) => places.frame(id)),
    job: lookup((places) => (id) => places.job(id)),
    turn: lookup((places) => (id) => places.turn(id)),
  };
};
