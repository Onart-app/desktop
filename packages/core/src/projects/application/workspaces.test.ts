import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  MEMORY_MAIN_NAME,
  MEMORY_PLACE,
  makeFixedClock,
  makeMemoryActivity,
  makeMemoryEventBus,
  makeMemoryProjects,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeOutputRootPolicy } from '../domain/output-root-policy.ts';
import { makeAddProject } from './add-project.ts';
import { makeListProjects } from './list-projects.ts';
import {
  makeAddWorkspace,
  makeRemoveWorkspace,
  makeListWorkspaces,
  makeMoveProject,
  makeOrderWorkspace,
  makeRenameWorkspace,
} from './workspaces.ts';

import type { ProjectId, Workspace } from '@onart/contracts';

/** No empty project for a new workspace: these tests count the projects they add themselves (`ensure-collection.test.ts` has the rule). */
const none = (): Promise<undefined> => Promise.resolve(undefined);

const SESSION: Workspace = {
  id: 'wsp_anonymous0',
  name: 'Session',
  kind: 'anonymous',
  position: -1,
  createdAt: '2026-10-28T00:00:00.000Z',
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};

const setup = (trashed?: (id: ProjectId) => number) => {
  const clock = makeFixedClock('2026-10-28T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects({ trashed });
  const workspaces = makeMemoryWorkspaces([SESSION]);
  const deps = { workspaces, projects, ids: makeSequentialIds(), clock, bus };
  return {
    bus,
    projects,
    workspaces,
    list: makeListWorkspaces(deps),
    add: makeAddWorkspace({ ...deps, ...MEMORY_PLACE, ensureCollection: none }),
    rename: makeRenameWorkspace(deps),
    order: makeOrderWorkspace(deps),
    remove: makeRemoveWorkspace({
      ...deps,
      endTombstone: (id) => {
        projects.remove(id);
        return Promise.resolve();
      },
    }),
    move: makeMoveProject(deps),
    addProject: makeAddProject({
      ...deps,
      outputRootPolicy: makeOutputRootPolicy({ drives: ['C:'], folders: [] }),
      ...MEMORY_PLACE,
    }),
    listProjects: makeListProjects({ projects, activity: makeMemoryActivity(), workspaces }),
  };
};

const reasonOf = async (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => undefined,
    (error: unknown) => {
      const { code, details } = error as {
        code: string;
        details?: { reason?: string; projects?: string[] };
      };
      return { code, reason: details?.reason, projects: details?.projects };
    },
  );

describe('workspaces', () => {
  it('adds a normal workspace last in the order, refusing a name another has in any letter case', async () => {
    const { add, list, bus } = setup();

    const work = await add({ name: 'Work' });

    // the order runs from the highest place: a new workspace takes the one below the lowest
    expect(work).toMatchObject({ name: 'Work', kind: 'normal', position: -2 });
    expect((await list()).map((one) => one.name)).toEqual([MEMORY_MAIN_NAME, 'Session', 'Work']);
    expect(bus.events.map((event) => [event.type, event.workspaceId])).toEqual([
      ['workspace.changed', undefined],
    ]);
    expect(await reasonOf(add({ name: 'WORK' }))).toEqual({
      code: 'CONFLICT',
      reason: 'name-taken',
      projects: undefined,
    });
  });

  it('leaves the anonymous session out of a list that asks for normal workspaces only', async () => {
    const { list } = setup();

    expect((await list({ normalOnly: true })).map((one) => one.kind)).toEqual(['normal']);
  });

  it('renames, answers the same name without an event, and leaves the session alone', async () => {
    const { add, rename, bus } = setup();
    const work = await add({ name: 'Work' });
    bus.events.length = 0;

    expect(await rename({ id: work.id, name: 'Work' })).toEqual(work);
    expect(bus.events).toHaveLength(0);
    expect(await rename({ id: work.id, name: 'Private' })).toMatchObject({ name: 'Private' });
    expect(bus.events).toHaveLength(1);
    expect(await reasonOf(rename({ id: SESSION.id, name: 'x' }))).toMatchObject({
      reason: 'anonymous',
    });
  });

  it('deletes an empty normal workspace only: the session and one that holds projects are refused', async () => {
    const { add, addProject, remove, workspaces } = setup();
    const work = await add({ name: 'Work' });
    await addProject({ slug: 'banner', outputRoot: 'E:\\banner', workspaceId: work.id });

    expect(await reasonOf(remove({ id: work.id }))).toEqual({
      code: 'CONFLICT',
      reason: 'not-empty',
      projects: ['banner'],
    });
    expect(await reasonOf(remove({ id: SESSION.id }))).toMatchObject({ reason: 'anonymous' });
    const spare = await add({ name: 'Spare' });
    expect(await remove({ id: spare.id })).toEqual({ id: spare.id });
    expect(workspaces.list().map((one) => one.id)).toEqual([
      MAIN_WORKSPACE_ID,
      SESSION.id,
      work.id,
    ]);
  });

  it('puts a workspace first, last or beside another in the user’s order, and says nothing when it stands there already', async () => {
    const { add, order, workspaces, bus } = setup();
    const work = await add({ name: 'Work' });
    const home = await add({ name: 'Home' });
    const names = (): string[] =>
      workspaces
        .list()
        .filter((one) => one.kind === 'normal')
        .map((one) => one.name);
    expect(names()).toEqual([MEMORY_MAIN_NAME, 'Work', 'Home']);
    bus.events.length = 0;

    await order({ id: home.id, to: 'first' });
    expect(names()).toEqual(['Home', MEMORY_MAIN_NAME, 'Work']);
    await order({ id: home.id, to: 'last' });
    expect(names()).toEqual([MEMORY_MAIN_NAME, 'Work', 'Home']);
    await order({ id: work.id, before: MAIN_WORKSPACE_ID });
    expect(names()).toEqual(['Work', MEMORY_MAIN_NAME, 'Home']);
    await order({ id: work.id, after: home.id });
    expect(names()).toEqual([MEMORY_MAIN_NAME, 'Home', 'Work']);
    expect(bus.events.map((event) => event.type)).toEqual(Array(4).fill('workspace.changed'));

    // already last: the same answer, no event
    expect(await order({ id: work.id, to: 'last' })).toMatchObject({ id: work.id });
    expect(bus.events).toHaveLength(4);
    // the session is no place and no anchor; an anchor cannot be the workspace itself
    expect(await reasonOf(order({ id: SESSION.id, to: 'first' }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await reasonOf(order({ id: work.id, before: SESSION.id }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await reasonOf(order({ id: work.id, before: work.id }))).toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('refuses a workspace whose deleted projects still have frames in the trash, naming how many', async () => {
    const left = { count: 2 };
    const { add, addProject, remove, projects, workspaces } = setup(() => left.count);
    const work = await add({ name: 'Work' });
    const banner = await addProject({
      slug: 'banner',
      outputRoot: 'E:\\banner',
      workspaceId: work.id,
    });
    projects.bury(banner.id, '2026-10-29T00:00:00.000Z');

    await expect(remove({ id: work.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'not-empty', projects: [], trashed: 2 },
    });

    left.count = 0;
    expect(await remove({ id: work.id })).toEqual({ id: work.id });
    expect(projects.findTombstone(banner.id)).toBeUndefined();
    expect(workspaces.findById(work.id)).toBeUndefined();
  });

  it('never deletes the last normal workspace', async () => {
    const { remove } = setup();

    expect(await reasonOf(remove({ id: MAIN_WORKSPACE_ID }))).toMatchObject({ reason: 'last' });
  });

  it('adds a project to the named workspace, or to the first normal one, and never to the session', async () => {
    const { add, addProject } = setup();
    const work = await add({ name: 'Work' });

    expect((await addProject({ slug: 'a', outputRoot: 'E:\\a' })).workspaceId).toBe(
      MAIN_WORKSPACE_ID,
    );
    expect(
      (await addProject({ slug: 'b', outputRoot: 'E:\\b', workspaceId: work.id })).workspaceId,
    ).toBe(work.id);
    expect(
      await reasonOf(addProject({ slug: 'c', outputRoot: 'E:\\c', workspaceId: SESSION.id })),
    ).toMatchObject({ code: 'CONFLICT', reason: 'anonymous' });
  });

  it('moves a project row between normal workspaces, announcing project.updated and workspace.changed, and not into or out of the session', async () => {
    const { add, addProject, move, bus, listProjects } = setup();
    const work = await add({ name: 'Work' });
    const banner = await addProject({ slug: 'banner', outputRoot: 'E:\\banner' });
    bus.events.length = 0;

    const moved = await move({ projectId: banner.id, workspaceId: work.id });

    expect(moved).toEqual({ ...banner, workspaceId: work.id });
    expect(bus.events.map((event) => [event.type, event.workspaceId])).toEqual([
      ['project.updated', undefined],
      ['workspace.changed', undefined],
    ]);
    expect((await listProjects()).map((one) => [one.slug, one.workspaceId])).toEqual([
      ['banner', work.id],
    ]);
    expect(await move({ projectId: banner.id, workspaceId: work.id })).toEqual(moved);
    expect(bus.events).toHaveLength(2);
    expect(await reasonOf(move({ projectId: banner.id, workspaceId: SESSION.id }))).toMatchObject({
      reason: 'anonymous',
    });
  });

  it('keeps a project name unique inside its workspace: another workspace may use it, a move into a workspace that has it takes the next free name', async () => {
    const { add, addProject, move, listProjects } = setup();
    const work = await add({ name: 'Work' });
    const banner = await addProject({ slug: 'banner', name: 'Banner', outputRoot: 'E:\\banner' });

    // the same name in another workspace is no clash; the same workspace still refuses it
    const other = await addProject({
      slug: 'banner-2',
      name: 'banner',
      outputRoot: 'E:\\banner-2',
      workspaceId: work.id,
    });
    expect(
      await reasonOf(addProject({ slug: 'third', name: 'BANNER', outputRoot: 'E:\\third' })),
    ).toMatchObject({ reason: 'name-taken' });

    const moved = await move({ projectId: banner.id, workspaceId: work.id });

    expect(moved.name).toBe('Banner 2');
    expect(
      (await listProjects()).map((one) => [one.slug, one.name, one.workspaceId]).sort(),
    ).toEqual(
      [
        ['banner', 'Banner 2', work.id],
        ['banner-2', other.name, work.id],
      ].sort(),
    );
  });

  it('lists the projects of the session only to a caller that does not ask for normal workspaces only', async () => {
    const { addProject, listProjects, projects } = setup();
    const banner = await addProject({ slug: 'banner', outputRoot: 'E:\\banner' });
    // the session's project is made the way the anonymous start will make it, not through `projects.add`
    projects.insert({
      ...banner,
      id: 'prj_session000',
      slug: 'seans',
      name: 'Session',
      workspaceId: SESSION.id,
    });

    expect((await listProjects()).map((one) => one.slug).sort()).toEqual(['banner', 'seans']);
    expect((await listProjects({ normalOnly: true })).map((one) => one.slug)).toEqual(['banner']);
  });
});
