import { StudioEventSchema } from '@onart/contracts';
import { EVENT_RETENTION, eventStorable, eventWorkspaceOf, toEnvelope } from '@onart/core';
import { z } from 'zod';

import { makeEventPlaces } from './event-workspace.ts';
import { perDatabase } from './per-database.ts';

import type { Clock, EventBounds, EventBus, EventListener } from '@onart/core';
import type { StudioEvent } from '@onart/contracts';
import type { DatabaseSync } from 'node:sqlite';

const EventRowSchema = z.object({
  id: z.int().positive(),
  type: z.string(),
  at: z.string(),
  data: z.string(),
  workspace_id: z.string().nullable(),
});

const RangeRowSchema = z.object({
  oldest: z.int().positive().nullable(),
  newest: z.int().positive().nullable(),
});

const SequenceRowSchema = z.object({ seq: z.int().nonnegative().nullable() });

/** What a table stores of an event whose id it settles. */
interface StoredDraft {
  readonly type: string;
  readonly at: string;
  readonly data: unknown;
  readonly workspaceId: string | undefined;
}

/** What `makeSqliteEventBus` needs. */
export interface SqliteEventBusOptions {
  db: DatabaseSync;
  /**
   * The anonymous session's in-memory database while one lives: the events of its workspace are stored there, never in
   * `db`. Read at each call, since the database is a new handle at each session.
   */
  session?: (() => DatabaseSync | undefined) | undefined;
  clock: Clock;
  /** How many events to keep (default `EVENT_RETENTION`, 10 000). */
  retain?: number;
  /** Told when a subscriber throws; the others still get the event. */
  onListenerError?: (error: unknown) => void;
}

/** A stored row as an event; undefined for a row that no longer parses (a newer writer's event type). */
const toEvent = (row: unknown): StudioEvent | undefined => {
  const { workspace_id: workspaceId, ...parsed } = EventRowSchema.parse(row);
  const event = StudioEventSchema.safeParse({
    ...parsed,
    ...(workspaceId === null ? {} : { workspaceId }),
    data: JSON.parse(parsed.data) as unknown,
  });
  return event.success ? event.data : undefined;
};

/**
 * The newest id the table ever gave (`sqlite_sequence` keeps it after the rows are pruned), as an SQL expression: a new id is
 * at least the one after it, so a second writer of the same file (a test's second studio) cannot collide with this one.
 */
const NEWEST_EVER = "(SELECT COALESCE(MAX(seq), 0) FROM sqlite_sequence WHERE name = 'events')";

/** The bus's statements over one database's `events` table. */
const eventsOver = perDatabase((db: DatabaseSync) => {
  const insert = db.prepare(
    `INSERT INTO events (id, type, at, data, workspace_id) VALUES (MAX(?, ${NEWEST_EVER} + 1), ?, ?, ?, ?)`,
  );
  const prune = db.prepare('DELETE FROM events WHERE id <= ?');
  const after = db.prepare(
    'SELECT id, type, at, data, workspace_id FROM events WHERE id > ? ORDER BY id',
  );
  const range = db.prepare('SELECT MIN(id) AS oldest, MAX(id) AS newest FROM events');
  return {
    /** Stores the event under `wanted`, or the id after the newest the table ever gave if that is higher; answers the id used. */
    insert: (wanted: number, draft: StoredDraft): number =>
      Number(
        insert.run(
          wanted,
          draft.type,
          draft.at,
          JSON.stringify(draft.data),
          draft.workspaceId ?? null,
        ).lastInsertRowid,
      ),
    prune: (upTo: number): void => {
      prune.run(upTo);
    },
    after: (afterId: number): StudioEvent[] =>
      after
        .all(afterId)
        .map(toEvent)
        .filter((event) => event !== undefined),
    range: (): EventBounds | undefined => {
      const row = RangeRowSchema.parse(range.get());
      return row.oldest === null || row.newest === null
        ? undefined
        : { oldest: row.oldest, newest: row.newest };
    },
  };
});

/** The newest id `db`'s events ever had; 0 for none. */
const newestIdEver = (db: DatabaseSync): number =>
  SequenceRowSchema.parse(db.prepare(`SELECT ${NEWEST_EVER} AS seq`).get()).seq ?? 0;

/** The events tables the bus keeps: the studio's, and the session's while its database is open. */
const makeTables = (db: DatabaseSync, session: () => DatabaseSync | undefined) => {
  const studio = eventsOver(db);
  const holds = db.prepare('SELECT 1 AS held FROM workspaces WHERE id = ?');
  return {
    /** The tables of the open databases, the session's last. */
    open: () => {
      const live = session();
      return live === undefined ? [studio] : [studio, eventsOver(live)];
    },
    /** Where an event of `workspaceId` is kept: with the session when only its database knows the workspace. */
    of: (workspaceId: string | undefined) => {
      const live = session();
      return live === undefined || workspaceId === undefined || holds.get(workspaceId) !== undefined
        ? studio
        : eventsOver(live);
    },
  };
};

/**
 * core's `EventBus`, persisted: `publish` takes the next id from one counter (seeded from the
 * newest id `db` ever gave, so monotonic; only a session's ids, gone with its database, can come again after a restart: a
 * client resuming from one is above the newest stored, so it is a new client), stores the envelope in the `events` table of the database its
 * workspace lives in, prunes everything older than the newest `retain` from both, then fans the event out to every
 * subscriber in the same call; `bounds` is the oldest and newest kept id of the two together, and `readAfter` merges both by
 * id. A row that no longer parses (a newer writer's event type) is skipped on replay, not fatal.

 * The anonymous session's events (an event whose workspace `db` does not hold, while the session's database is open)
 * go to the session's database and are gone with it; one counter keeps their ids ascending among the others, which the
 * stream needs (it drops an id below the last it sent). A second writer of `db` (a test's second studio on one data dir)
 * is allowed: an id is never below the newest `db` ever gave.

 * Every subscriber hears the events in id order: a subscriber that publishes while it hears an event (the queue's sweep
 * answering a change of memory) does not overtake it. The nested event is stored and numbered at once and delivered when the
 * fan-out of the one in hand is over, still inside the outer `publish` call. The stream drops an event with an id below the
 * last one it sent, so an overtaken `memory.changed` would never have reached the SPA.
 */
export const makeSqliteEventBus = ({
  db,
  session = () => undefined,
  clock,
  retain = EVENT_RETENTION,
  onListenerError,
}: SqliteEventBusOptions): EventBus => {
  const tables = makeTables(db, session);
  const places = makeEventPlaces(db, session);
  const listeners = new Set<EventListener>();
  let last = newestIdEver(db);
  /** Events stored and numbered but not yet fanned out: those published by a subscriber while another event is in its fan-out. */
  const undelivered: StudioEvent[] = [];
  let delivering = false;

  const fanOut = (event: StudioEvent): void => {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch (error) {
        onListenerError?.(error);
      }
    }
  };

  return {
    publish: (draft) => {
      const at = clock.now().toISOString();
      const workspaceId = eventWorkspaceOf(draft, places);
      last = eventStorable(draft, places)
        ? tables.of(workspaceId).insert(last + 1, {
            type: draft.type,
            at,
            data: draft.data,
            workspaceId,
          })
        : last + 1;
      const event = toEnvelope(last, at, draft, workspaceId);
      for (const table of tables.open()) {
        table.prune(last - retain);
      }
      undelivered.push(event);
      if (delivering) {
        return event; // a subscriber published: the outer call delivers it after the event it is on
      }
      delivering = true;
      try {
        for (let next = undelivered.shift(); next !== undefined; next = undelivered.shift()) {
          fanOut(next);
        }
      } finally {
        delivering = false;
      }
      return event;
    },
    readAfter: (afterId) =>
      tables
        .open()
        .flatMap((table) => table.after(afterId))
        .sort((a, b) => a.id - b.id),
    bounds: (): EventBounds | undefined => {
      const ranges = tables
        .open()
        .map((table) => table.range())
        .filter((range) => range !== undefined);
      return ranges.length === 0
        ? undefined
        : {
            oldest: Math.min(...ranges.map((range) => range.oldest)),
            newest: Math.max(...ranges.map((range) => range.newest)),
          };
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    subscriberCount: () => listeners.size,
  };
};
