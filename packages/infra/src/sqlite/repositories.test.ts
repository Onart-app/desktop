import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { makeSqliteEventBus } from './sqlite-event-bus.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteThreads } from './thread-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Clock, EventDraft } from '@onart/core';
import type { Project, StudioEvent } from '@onart/contracts';

const clock: Clock = { now: () => new Date('2026-10-16T12:00:00.000Z') };

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-repos-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'Fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\fern new art\\out', wsl: '/mnt/e/fern new art/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};

const engine = (state: 'starting' | 'ready'): EventDraft => ({
  type: 'engine.status',
  data: { kind: 'comfy', state, model: null },
});

describe('makeSqliteProjects', () => {
  it('stores snake_case rows and reads camelCase projects with their path pair', () => {
    const projects = makeSqliteProjects(database.db);
    const second: Project = {
      ...PROJECT,
      id: 'prj_bbbbbbbbbb',
      slug: 'other',
      defaultModel: 'qwen-image-2.1',
      createdAt: '2026-10-16T11:30:00.000Z',
    };
    projects.insert(second);
    projects.insert(PROJECT);

    expect(projects.list()).toEqual([PROJECT, second]);
    expect(projects.findById('prj_bbbbbbbbbb')).toEqual(second);
    expect(projects.findBySlug('fern')).toEqual(PROJECT);
    expect(projects.findBySlug('nope')).toBeUndefined();
    expect(database.db.prepare('SELECT output_root, default_model FROM projects').all()).toEqual([
      { output_root: 'E:\\fern new art\\out', default_model: 'qwen-image-2.1' },
      { output_root: 'E:\\fern new art\\out', default_model: null },
    ]);
  });

  it('refuses a taken slug with CONFLICT', () => {
    const projects = makeSqliteProjects(database.db);
    projects.insert(PROJECT);

    expect(() => {
      projects.insert({ ...PROJECT, id: 'prj_cccccccccc' });
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);
  });
});

describe('makeSqliteProjects rename, close and reopen', () => {
  const OTHER: Project = { ...PROJECT, id: 'prj_bbbbbbbbbb', slug: 'other', name: 'Other' };

  it('renames the name only and answers NOT_FOUND for an unknown id', () => {
    const projects = makeSqliteProjects(database.db);
    projects.insert(PROJECT);

    projects.rename(PROJECT.id, 'Banner');

    expect(projects.findById(PROJECT.id)).toEqual({ ...PROJECT, name: 'Banner' });
    expect(projects.findBySlug('fern')?.outputRoot).toEqual(PROJECT.outputRoot);
    expect(() => {
      projects.rename('prj_zzzzzzzzzz', 'x');
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });

  it('hides a closed project from list, findById and findBySlug, and shows it again on reopen', () => {
    const projects = makeSqliteProjects(database.db);
    projects.insert(PROJECT);
    projects.insert(OTHER);

    projects.close(PROJECT.id);

    expect(projects.list()).toEqual([OTHER]);
    expect(projects.findById(PROJECT.id)).toBeUndefined();
    expect(projects.findBySlug('fern')).toBeUndefined();
    expect(projects.findById(OTHER.id)).toEqual(OTHER);
    expect(() => {
      projects.close('prj_zzzzzzzzzz');
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);

    projects.reopen(PROJECT.id);

    expect(projects.list()).toEqual([PROJECT, OTHER]);
    expect(projects.findBySlug('fern')).toEqual(PROJECT);
  });

  it('removes the project row, leaves another project, and frees the slug', () => {
    const projects = makeSqliteProjects(database.db);
    projects.insert(PROJECT);
    projects.insert(OTHER);
    projects.close(PROJECT.id);

    projects.remove(PROJECT.id);

    expect(projects.list()).toEqual([OTHER]);
    expect(database.db.prepare('SELECT id FROM projects').all()).toEqual([{ id: OTHER.id }]);
    projects.insert({ ...PROJECT, id: 'prj_cccccccccc' });
    expect(projects.findBySlug('fern')?.id).toBe('prj_cccccccccc');
  });
});

describe('makeSqliteThreads', () => {
  it('finds a thread by id and by slug within its project, and refuses a twin', () => {
    makeSqliteProjects(database.db).insert(PROJECT);
    const threads = makeSqliteThreads(database.db);
    const thread = {
      id: 'thr_aaaaaaaaaa',
      projectId: PROJECT.id,
      slug: 'red-scarf',
      createdAt: '2026-10-16T12:00:00.000Z',
    } as const;
    threads.insert(thread);

    expect(threads.findById(thread.id)).toEqual(thread);
    expect(threads.findBySlug(PROJECT.id, 'red-scarf')).toEqual(thread);
    expect(threads.findBySlug('prj_bbbbbbbbbb', 'red-scarf')).toBeUndefined();
    expect(() => {
      threads.insert({ ...thread, id: 'thr_bbbbbbbbbb' });
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }) as Error);
  });
});

describe('makeSqliteEventBus', () => {
  it('stamps monotonic ids, persists the envelopes and fans them out', () => {
    const bus = makeSqliteEventBus({ db: database.db, clock });
    const seen: StudioEvent[] = [];
    const unsubscribe = bus.subscribe((event) => seen.push(event));

    const first = bus.publish(engine('starting'));
    unsubscribe();
    bus.publish(engine('ready'));

    expect(first).toEqual({
      id: 1,
      type: 'engine.status',
      at: '2026-10-16T12:00:00.000Z',
      data: { kind: 'comfy', state: 'starting', model: null },
    });
    expect(seen).toEqual([first]);
    expect(bus.readAfter(0).map((event) => event.id)).toEqual([1, 2]);
    expect(bus.readAfter(1)).toEqual([
      { ...first, id: 2, data: { kind: 'comfy', state: 'ready', model: null } },
    ]);
  });

  it('keeps the newest `retain` events and never reuses a pruned id, across reopen', () => {
    const bus = makeSqliteEventBus({ db: database.db, clock, retain: 3 });
    for (let index = 0; index < 5; index += 1) {
      bus.publish(engine('ready'));
    }
    expect(bus.readAfter(0).map((event) => event.id)).toEqual([3, 4, 5]);
    database.db.exec('DELETE FROM events');
    database.close();

    database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
    const reopened = makeSqliteEventBus({ db: database.db, clock, retain: 3 });
    expect(reopened.publish(engine('ready')).id).toBe(6);
  });

  it('reports the oldest and newest kept ids, and the subscriber count', () => {
    const bus = makeSqliteEventBus({ db: database.db, clock, retain: 3 });
    expect(bus.bounds()).toBeUndefined();
    for (let index = 0; index < 5; index += 1) {
      bus.publish(engine('ready'));
    }
    expect(bus.bounds()).toEqual({ oldest: 3, newest: 5 });

    expect(bus.subscriberCount()).toBe(0);
    const unsubscribe = bus.subscribe(() => undefined);
    expect(bus.subscriberCount()).toBe(1);
    unsubscribe();
    expect(bus.subscriberCount()).toBe(0);
  });

  it('reports a throwing subscriber and still delivers to the others', () => {
    const errors: unknown[] = [];
    const bus = makeSqliteEventBus({
      db: database.db,
      clock,
      onListenerError: (error) => errors.push(error),
    });
    const seen: number[] = [];
    bus.subscribe(() => {
      throw new Error('broken');
    });
    bus.subscribe((event) => seen.push(event.id));
    bus.publish(engine('ready'));

    expect(seen).toEqual([1]);
    expect(errors).toHaveLength(1);
  });

  it('delivers an event published by a subscriber after the one it answers, so every subscriber hears id order', () => {
    // The queue's sweep answers `memory.changed` with `queue.status` from inside the fan-out; the stream drops an event below
    // the last id it sent, so a later subscriber that heard the answer first never passed the change on (the memory
    // window kept reading «loading» while the queue pill already read «running»).
    const bus = makeSqliteEventBus({ db: database.db, clock });
    bus.subscribe((event) => {
      if (event.type === 'engine.status') {
        bus.publish({
          type: 'gpu.status',
          data: { name: 'x', totalMb: 1, freeMb: 1, foreign: [] },
        });
      }
    });
    const heard: number[] = [];
    bus.subscribe((event) => heard.push(event.id));

    const first = bus.publish(engine('ready'));
    expect(first.id).toBe(1);
    expect(heard).toEqual([1, 2]);
    expect(bus.readAfter(0).map((event) => event.id)).toEqual([1, 2]);
  });

  it('skips a stored row of an unknown type on replay', () => {
    const bus = makeSqliteEventBus({ db: database.db, clock });
    database.db
      .prepare('INSERT INTO events (type, at, data) VALUES (?, ?, ?)')
      .run('future.thing', '2026-10-16T12:00:00.000Z', '{}');
    bus.publish(engine('ready'));

    expect(bus.readAfter(0).map((event) => event.id)).toEqual([2]);
  });
});
