import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openStudioDatabase } from './open-database.ts';
import { makeSqliteProjects } from './project-repository.ts';
import { makeSqliteEventBus } from './sqlite-event-bus.ts';
import { makeSqliteThreads } from './thread-repository.ts';
import { makeSqliteWorkspaces } from './workspace-repository.ts';

import type { StudioDatabase } from './open-database.ts';
import type { Project, Workspace } from '@onart/contracts';
import type { Clock } from '@onart/core';

const clock: Clock = { now: () => new Date('2026-10-28T12:00:00.000Z') };
const AT = '2026-10-28T12:00:00.000Z';
/** The name the first migration seeds the main workspace with: what a migration test reads back. */
const SEEDED_MAIN_NAME = 'Основний';
const SESSION: Workspace = {
  id: 'wsp_aaaaaaaaaa',
  name: 'Session',
  kind: 'anonymous',
  position: 1,
  createdAt: AT,
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};

let dir: string;
let database: StudioDatabase;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-workspaces-repo-'));
  database = openStudioDatabase({ file: join(dir, 'studio.db'), clock });
});
afterEach(() => {
  database.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const project = (letter: string, workspaceId: Project['workspaceId']): Project => ({
  id: `prj_${letter.repeat(10)}`,
  slug: `p-${letter}`,
  name: letter,
  workspaceId,
  outputRoot: pathPairFromWindows(`E:\\out\\${letter}`),
  createdAt: AT,
});

describe('makeSqliteWorkspaces', () => {
  it('holds «Основний» from the first migration, adds, renames and removes, listing from the highest position', () => {
    const workspaces = makeSqliteWorkspaces(database.db);
    workspaces.insert({ ...SESSION, kind: 'normal', name: 'Work', position: -1 });

    expect(workspaces.list().map((one) => [one.name, one.kind, one.position])).toEqual([
      [SEEDED_MAIN_NAME, 'normal', 0],
      ['Work', 'normal', -1],
    ]);
    workspaces.rename(SESSION.id, 'Private');
    expect(workspaces.findById(SESSION.id)?.name).toBe('Private');
    workspaces.remove(SESSION.id);
    expect(workspaces.findById(SESSION.id)).toBeUndefined();
    expect(() => {
      workspaces.rename(SESSION.id, 'x');
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });

  it('writes places, so the order survives a reopened database, and refuses a place for an unknown workspace', () => {
    const workspaces = makeSqliteWorkspaces(database.db);
    workspaces.insert({ ...SESSION, kind: 'normal', name: 'Work', position: -1 });

    workspaces.setPositions([{ id: SESSION.id, position: 5 }]);

    expect(workspaces.list().map((one) => one.name)).toEqual(['Work', SEEDED_MAIN_NAME]);
    expect(() => {
      workspaces.setPositions([{ id: 'wsp_zzzzzzzzzz', position: 1 }]);
    }).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }) as Error);
  });

  it('refuses to remove a workspace that still holds a project, and moves a project between workspaces', () => {
    const workspaces = makeSqliteWorkspaces(database.db);
    const projects = makeSqliteProjects(database.db);
    workspaces.insert({ ...SESSION, kind: 'normal' });
    projects.insert(project('a', SESSION.id));

    expect(() => {
      workspaces.remove(SESSION.id);
    }).toThrow(expect.objectContaining({ code: 'INTERNAL' }) as Error);
    projects.setWorkspace('prj_aaaaaaaaaa', MAIN_WORKSPACE_ID);
    expect(projects.findById('prj_aaaaaaaaaa')?.workspaceId).toBe(MAIN_WORKSPACE_ID);
    workspaces.remove(SESSION.id);
  });
});

describe('the event bus and workspaces', () => {
  const setup = () => {
    makeSqliteWorkspaces(database.db).insert(SESSION);
    const projects = makeSqliteProjects(database.db);
    projects.insert(project('a', MAIN_WORKSPACE_ID));
    projects.insert(project('b', SESSION.id));
    makeSqliteThreads(database.db).insert({
      id: 'thr_bbbbbbbbbb',
      projectId: 'prj_bbbbbbbbbb',
      slug: 'main',
      createdAt: AT,
    });
    return makeSqliteEventBus({ db: database.db, clock });
  };

  it('stamps an event with the workspace of the project its data names, and replays it so', () => {
    const bus = setup();

    bus.publish({ type: 'project.updated', data: project('a', MAIN_WORKSPACE_ID) });
    bus.publish({ type: 'project.updated', data: project('b', SESSION.id) });
    bus.publish({
      type: 'pick.changed',
      data: {
        seq: 1,
        frameId: 'frm_bbbbbbbbbb',
        threadId: 'thr_bbbbbbbbbb',
        action: 'like',
        author: 'user',
        at: AT,
      },
    });
    bus.publish({ type: 'library.changed', data: { kind: 'profiles' } });

    expect(bus.readAfter(0).map((event) => event.workspaceId)).toEqual([
      MAIN_WORKSPACE_ID,
      SESSION.id,
      SESSION.id,
      undefined,
    ]);
  });

  it('keeps the workspace a publisher names, as a project that is gone needs', () => {
    const bus = setup();

    const deleted = bus.publish({
      type: 'project.deleted',
      workspaceId: SESSION.id,
      data: { id: 'prj_bbbbbbbbbb', frames: 0, assets: 0 },
    });

    expect(deleted.workspaceId).toBe(SESSION.id);
    expect(bus.readAfter(0)[0]?.workspaceId).toBe(SESSION.id);
  });
});
