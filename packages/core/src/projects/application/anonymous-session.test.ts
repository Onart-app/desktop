import {
  ANONYMOUS_PROJECT_NAME,
  ANONYMOUS_PROJECT_SLUG,
  MAIN_WORKSPACE_ID,
  SlugSchema,
} from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  MEMORY_PLACE,
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryProjects,
  makeMemorySessionDatabase,
  makeMemorySessionFolders,
  makeMemorySessionKey,
  makeMemorySessionTraces,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeOutputRootPolicy } from '../domain/output-root-policy.ts';
import { makeAddProject } from './add-project.ts';
import { makeAnonymousSession } from './anonymous-session.ts';
import { makeDeleteProject } from './delete-project.ts';

import type { ProjectId } from '@onart/contracts';

/** A session over fakes beside a normal project `real`; `frames` is what `unsaved` counts per project. */
const setup = async () => {
  const clock = makeFixedClock('2026-10-29T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects();
  const workspaces = makeMemoryWorkspaces();
  const ids = makeSequentialIds();
  const folders = makeMemorySessionFolders();
  const database = makeMemorySessionDatabase();
  const key = makeMemorySessionKey();
  const traces = makeMemorySessionTraces(bus.events);
  const frames = new Map<ProjectId, number>();
  // the purge's steps on each project, in order: its jobs stopped, forgotten while the project still exists, the engines' memory dropped
  const steps: string[] = [];
  // an engine file of a job that could not go (a locked file, an engine still running its prompt)
  const engine = { forgetFails: false, memoryFails: false };
  const deleteProject = makeDeleteProject({
    projects,
    bus,
    clock: makeFixedClock('2026-10-18T12:00:00.000Z'),
    busy: () => false,
    holds: () => false,
    quiet: (_id, work) => Promise.try(work),
    removeFiles: (project) =>
      Promise.resolve({ frames: frames.get(project.id) ?? 0, assets: 0, kept: 0 }),
  });
  const addProject = makeAddProject({
    projects,
    workspaces,
    ids,
    clock,
    bus,
    outputRootPolicy: makeOutputRootPolicy({ drives: ['C:'], folders: [] }),
    ...MEMORY_PLACE,
  });
  const real = await addProject({ slug: 'real', outputRoot: 'E:\\real' });
  frames.set(real.id, 3);
  const session = makeAnonymousSession({
    workspaces,
    projects,
    ids,
    clock,
    bus,
    database,
    key,
    folders,
    traces,
    deleteProject,
    stopJobs: (projectId) =>
      Promise.try(() => {
        steps.push(`stop ${projectId}`);
      }),
    forgetJobs: (projectId) =>
      Promise.try(() => {
        steps.push(
          `forget ${projectId}${projects.findById(projectId) === undefined ? ' (gone)' : ''}`,
        );
        if (engine.forgetFails) {
          throw new Error('EBUSY: an engine file is locked');
        }
      }),
    forgetEngineMemory: () =>
      Promise.try(() => {
        steps.push('drop engine memory');
        if (engine.memoryFails) {
          throw new Error('the engine answered 500');
        }
      }),
    unsaved: (projectId) => frames.get(projectId) ?? 0,
  });
  return {
    bus,
    projects,
    workspaces,
    folders,
    database,
    key,
    traces,
    frames,
    steps,
    real,
    session,
    addProject,
    engine,
  };
};

const refusalOf = (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => undefined,
    (error: unknown) => {
      const { code, details } = error as { code: string; details?: unknown };
      return { code, details };
    },
  );

describe('the anonymous session', () => {
  it('starts once: a second start answers the live session', async () => {
    const { session, workspaces, projects, bus } = await setup();

    const first = await session.start();
    const again = await session.start();

    expect(again).toEqual(first);
    expect(workspaces.list().filter((one) => one.kind === 'anonymous')).toHaveLength(1);
    expect(projects.findById(first.projectId)).toMatchObject({
      slug: ANONYMOUS_PROJECT_SLUG,
      name: ANONYMOUS_PROJECT_NAME,
      workspaceId: first.workspaceId,
      outputRoot: { win: `E:\\data\\anonymous\\${first.workspaceId}\\frames` },
    });
    expect(await session.status()).toEqual({
      active: true,
      workspaceId: first.workspaceId,
      unsaved: 0,
    });
    expect(
      bus.events
        .filter((event) => event.type === 'workspace.changed')
        .map((one) => one.workspaceId),
    ).toEqual([first.workspaceId]);
  });

  it('refuses to end while frames are not kept, and with discard purges the session alone', async () => {
    const { session, workspaces, projects, folders, traces, frames, steps, real, bus } =
      await setup();
    const live = await session.start();
    frames.set(live.projectId, 2);

    expect(await refusalOf(session.end({ discard: false }))).toEqual({
      code: 'CONFLICT',
      details: { reason: 'unsaved', unsaved: 2 },
    });
    expect(projects.findById(live.projectId)).toBeDefined();

    expect(await session.end({ discard: true })).toEqual({ ended: true });
    expect(steps).toEqual([
      `stop ${live.projectId}`,
      `forget ${live.projectId}`,
      'drop engine memory',
    ]);
    expect(projects.findById(live.projectId)).toBeUndefined();
    expect(workspaces.findById(live.workspaceId)).toBeUndefined();
    expect(bus.events.some((event) => event.workspaceId === live.workspaceId)).toBe(false);
    expect(folders.entries.size).toBe(0);
    expect(traces.checkpoints).toBe(1);
    // the normal project beside it is whole
    expect(projects.list()).toEqual([real]);
    expect(workspaces.list().map((one) => one.id)).toEqual([MAIN_WORKSPACE_ID]);
    expect(await session.end({ discard: false })).toEqual({ ended: false });
  });

  it('purges what a crash left — the session and a folder no row names — and nothing on a clean start', async () => {
    const { session, workspaces, projects, folders, traces, real } = await setup();
    const live = await session.start();
    folders.entries.add('wsp_leftover00');

    expect(await session.purge()).toBe(true);
    expect(workspaces.findById(live.workspaceId)).toBeUndefined();
    expect(projects.list()).toEqual([real]);
    expect(folders.entries.size).toBe(0);

    expect(await session.purge()).toBe(false);
    expect(traces.checkpoints).toBe(1);
  });

  it('keeps the rows when an engine file could not go, and a later purge cleans them', async () => {
    const { session, workspaces, projects, folders, engine, real } = await setup();
    const live = await session.start();
    folders.entries.add(live.workspaceId);
    engine.forgetFails = true;

    await expect(session.end({ discard: true })).rejects.toThrow('EBUSY');
    // the job rows go with the project: it stays, and so do the workspace and its folder
    expect(projects.findById(live.projectId)).toBeDefined();
    expect(workspaces.findById(live.workspaceId)).toBeDefined();
    expect(folders.entries.has(live.workspaceId)).toBe(true);
    expect(await session.status()).toMatchObject({ active: true, workspaceId: live.workspaceId });

    engine.forgetFails = false;
    expect(await session.purge()).toBe(true);
    expect(workspaces.findById(live.workspaceId)).toBeUndefined();
    expect(projects.list()).toEqual([real]);
    expect(folders.entries.size).toBe(0);
  });

  it('refuses with the folder reason when only the folder would not go, and a second end removes it', async () => {
    const { session, workspaces, folders, key, traces } = await setup();
    const live = await session.start();
    folders.entries.add(live.workspaceId);
    folders.held = true;

    expect(await refusalOf(session.end({ discard: true }))).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'folder' },
    });
    // the session is over: its rows and key are gone, only the folder stays
    expect(workspaces.findById(live.workspaceId)).toBeUndefined();
    expect(key.isOpen).toBe(false);
    expect(folders.entries.size).toBe(1);
    expect(await session.status()).toEqual({ active: false, unsaved: 0 });

    folders.held = false;
    expect(await session.end({ discard: false })).toEqual({ ended: true });
    expect(folders.entries.size).toBe(0);
    expect(traces.checkpoints).toBe(2);
    expect(await session.end({ discard: false })).toEqual({ ended: false });
  });

  it('keeps the project, the database and the key when the engines’ memory could not be dropped, and a later end drops it', async () => {
    const { session, database, key, projects, engine } = await setup();
    const live = await session.start();

    engine.memoryFails = true;
    await expect(session.end({ discard: true })).rejects.toThrow('500');
    expect(projects.findById(live.projectId)).toBeDefined();
    expect(database.isOpen).toBe(true);
    expect(key.isOpen).toBe(true);

    engine.memoryFails = false;
    expect(await session.end({ discard: true })).toEqual({ ended: true });
    expect(database.isOpen).toBe(false);
    expect(key.isOpen).toBe(false);
  });

  it('opens its database at the start, and closes it when the session ends — not while an engine file could not go', async () => {
    const { session, database, engine, folders } = await setup();
    expect(database.isOpen).toBe(false);

    const live = await session.start();
    expect(database.isOpen).toBe(true);
    folders.entries.add(live.workspaceId);

    engine.forgetFails = true;
    await expect(session.end({ discard: true })).rejects.toThrow('EBUSY');
    expect(database.isOpen).toBe(true);

    engine.forgetFails = false;
    expect(await session.end({ discard: true })).toEqual({ ended: true });
    expect(database.isOpen).toBe(false);
  });

  it('holds the key of its pictures while it lives, and forgets it when it ends — not while an engine file could not go', async () => {
    const { session, key, engine, folders } = await setup();
    expect(key.isOpen).toBe(false);

    const live = await session.start();
    expect(key.isOpen).toBe(true);
    folders.entries.add(live.workspaceId);

    engine.forgetFails = true;
    await expect(session.end({ discard: true })).rejects.toThrow('EBUSY');
    expect(key.isOpen).toBe(true);

    engine.forgetFails = false;
    await session.end({ discard: true });
    expect(key.isOpen).toBe(false);
  });

  it('purges a workspace an older build left in studio.db before it starts, and refuses to start when that fails', async () => {
    const { session, workspaces, projects, database, engine, real } = await setup();
    const left = await session.start();
    database.close(); // the row is now outside the session's database: it lives where an older build wrote it

    engine.forgetFails = true;
    await expect(session.start()).rejects.toThrow('EBUSY');
    expect(database.isOpen).toBe(false);
    expect(workspaces.findById(left.workspaceId)).toBeDefined();

    engine.forgetFails = false;
    const fresh = await session.start();
    expect(fresh.workspaceId).not.toBe(left.workspaceId);
    expect(workspaces.findById(left.workspaceId)).toBeUndefined();
    expect(projects.list().map((project) => project.id)).toEqual([real.id, fresh.projectId]);
    expect(database.isOpen).toBe(true);
  });

  it('leaves the word anonymous-session to the user’s projects: the session’s own slug is no slug a client can type', async () => {
    const { addProject } = await setup();

    expect(await addProject({ slug: 'anonymous-session', outputRoot: 'E:\\x' })).toMatchObject({
      slug: 'anonymous-session',
    });
    expect(SlugSchema.safeParse(ANONYMOUS_PROJECT_SLUG).success).toBe(false);
  });
});
