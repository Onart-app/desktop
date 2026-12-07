import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { makeStreamEvents } from '@onart/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { routeStores } from './route-stores.ts';
import { makeSessionSlot } from './session-database.ts';
import { makeSplitStores } from './split-stores.ts';
import { makeSqliteEventBus } from './sqlite-event-bus.ts';

import type { StudioDatabase } from './open-database.ts';
import type { SessionSlot } from './session-database.ts';
import type { SplitStores } from './split-stores.ts';
import type { Clock, EventBus, EventDraft } from '@onart/core';
import type { Project, StudioEvent, Workspace } from '@onart/contracts';

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };
const AT = '2026-10-16T12:00:00.000Z';

const SESSION: Workspace = {
  id: 'wsp_s3ss10n000',
  name: 'Сеанс',
  kind: 'anonymous',
  position: 5,
  createdAt: AT,
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};
const project = (id: string, workspaceId: string): Project => ({
  id: `prj_${id}`,
  slug: id,
  name: id,
  workspaceId: workspaceId as Project['workspaceId'],
  outputRoot: pathPairFromWindows(`E:\\out\\${id}`),
  createdAt: AT,
});
const REAL = project('n0rma1aaaa', MAIN_WORKSPACE_ID);
const LIVE = project('s3ss10n000', SESSION.id);

const gpu = (): EventDraft => ({
  type: 'gpu.status',
  data: { name: 'x', totalMb: 1, freeMb: 1, foreign: [] },
});
const created = (of: Project): EventDraft => ({ type: 'project.created', data: of });

let dir: string;
let studioDb: StudioDatabase;
let slot: SessionSlot<SplitStores>;
let bus: EventBus;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-session-events-'));
  studioDb = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
  slot = makeSessionSlot({ clock, build: makeSplitStores });
  const stores = routeStores(makeSplitStores(studioDb.db), () => slot.current()?.built);
  slot.open();
  stores.workspaces.insert(SESSION);
  stores.projects.insert(REAL);
  stores.projects.insert(LIVE);
  bus = makeSqliteEventBus({
    db: studioDb.db,
    session: () => slot.current()?.database.db,
    clock,
  });
});
afterEach(() => {
  slot.close();
  studioDb.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const ids = (events: readonly StudioEvent[]): number[] => events.map((event) => event.id);

describe('the event bus beside the session’s database', () => {
  it('keeps the session’s events out of studio.db and numbers all of them from one counter', () => {
    const first = bus.publish(created(REAL));
    const second = bus.publish(created(LIVE));
    const third = bus.publish(gpu());
    const nested = bus.publish({
      type: 'workspace.changed',
      workspaceId: SESSION.id,
      data: { id: SESSION.id },
    });

    expect([first, second, third, nested].map((event) => event.id)).toEqual([1, 2, 3, 4]);
    expect([second.workspaceId, nested.workspaceId]).toEqual([SESSION.id, SESSION.id]);
    const inStudio = studioDb.db.prepare('SELECT id, workspace_id FROM events ORDER BY id').all();
    expect(inStudio).toEqual([
      { id: 1, workspace_id: MAIN_WORKSPACE_ID },
      { id: 3, workspace_id: null },
    ]);
    expect(ids(bus.readAfter(0))).toEqual([1, 2, 3, 4]);
    expect(ids(bus.readAfter(2))).toEqual([3, 4]);
    expect(bus.bounds()).toEqual({ oldest: 1, newest: 4 });
  });

  it('hears but never stores a helper call’s label once its project is gone: a tab left in an ended session', () => {
    const heard: number[] = [];
    bus.subscribe((event) => heard.push(event.id));
    slot.close();
    const label = 'a line of the prompt';
    const status: EventDraft = {
      type: 'queue.status',
      data: {
        paused: false,
        running: null,
        queued: 0,
        waitingGpu: 0,
        waitingModel: 0,
        llm: [
          {
            id: 'llm_0000000000',
            kind: 'prompt',
            label,
            author: 'user',
            projectId: LIVE.id,
            state: 'waiting',
            createdAt: AT,
          },
        ],
        loaded: [],
        warming: null,
        spell: null,
        turns: [],
      },
    };

    const sent = bus.publish(status);
    const next = bus.publish(gpu());

    expect(heard).toEqual([sent.id, next.id]);
    expect(next.id).toBe(sent.id + 1);
    expect(JSON.stringify(studioDb.db.prepare('SELECT data FROM events').all())).not.toContain(
      label,
    );
  });

  it('loses none to the session’s end: the user’s stream keeps ascending ids across it, and the session’s are gone after', async () => {
    const stream = makeStreamEvents({ bus, clock });
    const heard: number[] = [];
    bus.subscribe((event) => heard.push(event.id));
    bus.publish(created(LIVE));
    bus.publish(gpu());
    const live = new AbortController();
    const resumed = (async () => {
      const got: number[] = [];
      for await (const event of stream(1, live.signal)) {
        got.push(event.id);
        if (got.length === 2) {
          live.abort();
        }
      }
      return got;
    })();
    bus.publish(created(LIVE));
    expect(await resumed).toEqual([2, 3]);

    slot.close();
    const after = bus.publish(gpu());

    expect(heard).toEqual([1, 2, 3, 4]);
    expect(after.id).toBe(4);
    expect(ids(bus.readAfter(0))).toEqual([2, 4]);
    expect(bus.bounds()).toEqual({ oldest: 2, newest: 4 });
  });
});
