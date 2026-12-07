import { DEFAULT_PROJECT_NAME, MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  MEMORY_PLACE,
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryProjects,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeOutputRootPolicy } from '../domain/output-root-policy.ts';
import { makeAddProject } from './add-project.ts';
import { makeEnsureCollection } from './ensure-collection.ts';
import { makeAddWorkspace, makeMoveProject } from './workspaces.ts';

import type { Workspace } from '@onart/contracts';

const SESSION: Workspace = {
  id: 'wsp_anonymous0',
  name: 'Сеанс',
  kind: 'anonymous',
  position: 9,
  createdAt: '2026-10-28T00:00:00.000Z',
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
};

const setup = () => {
  const clock = makeFixedClock('2026-10-28T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects();
  const workspaces = makeMemoryWorkspaces([SESSION]);
  const deps = { workspaces, projects, ids: makeSequentialIds(), clock, bus };
  const addProject = makeAddProject({
    ...deps,
    outputRootPolicy: makeOutputRootPolicy({ drives: ['C:'], folders: [] }),
    ...MEMORY_PLACE,
  });
  const ensureCollection = makeEnsureCollection({ projects, workspaces, addProject });
  return {
    bus,
    projects,
    workspaces,
    addProject,
    ensureCollection,
    addWorkspace: makeAddWorkspace({ ...deps, ...MEMORY_PLACE, ensureCollection }),
    move: makeMoveProject({ ...deps, ensureCollection }),
  };
};

const namesIn = (projects: ReturnType<typeof makeMemoryProjects>, workspace: string): string[] =>
  projects
    .list()
    .filter((project) => project.workspaceId === workspace)
    .map((project) => project.name);

describe('a workspace always holds a project', () => {
  it('starts a new workspace with an empty «Колекція»', async () => {
    const w = setup();

    const work = await w.addWorkspace({ name: 'Робота' });

    expect(namesIn(w.projects, work.id)).toEqual([DEFAULT_PROJECT_NAME]);
    expect(w.projects.list()[0]).toMatchObject({ slug: 'kolektsiia', workspaceId: work.id });
    expect(w.bus.events.map((event) => event.type)).toEqual([
      'workspace.changed',
      'project.created',
    ]);
  });

  it('keeps the name in each workspace and numbers only the slug when another workspace has it', async () => {
    const w = setup();

    const first = await w.addWorkspace({ name: 'Перший' });
    const second = await w.addWorkspace({ name: 'Другий' });

    expect(namesIn(w.projects, first.id)).toEqual([DEFAULT_PROJECT_NAME]);
    expect(namesIn(w.projects, second.id)).toEqual([DEFAULT_PROJECT_NAME]);
    expect(w.projects.list().map((project) => project.slug)).toEqual([
      'kolektsiia',
      'kolektsiia-2',
    ]);
  });

  it('gives a workspace with none one, and a workspace with one nothing', async () => {
    const w = setup();
    await w.addProject({ slug: 'banner', outputRoot: 'E:\\banner' });

    expect(await w.ensureCollection(MAIN_WORKSPACE_ID)).toBeUndefined();
    w.workspaces.insert({
      ...SESSION,
      id: 'wsp_empty000001',
      kind: 'normal',
      name: 'Пусто',
      position: 3,
    });
    const made = await w.ensureCollection('wsp_empty000001');

    expect(made).toMatchObject({ name: DEFAULT_PROJECT_NAME, workspaceId: 'wsp_empty000001' });
    expect(w.projects.list()).toHaveLength(2);
  });

  it('gives the anonymous session and an unknown workspace nothing', async () => {
    const w = setup();

    expect(await w.ensureCollection(SESSION.id)).toBeUndefined();
    expect(await w.ensureCollection('wsp_missing00000')).toBeUndefined();
    expect(w.projects.list()).toHaveLength(0);
  });

  it('gives the workspace a project when its last one moves out, and only then', async () => {
    const w = setup();
    const work = await w.addWorkspace({ name: 'Робота' });
    const banner = await w.addProject({ slug: 'banner', outputRoot: 'E:\\banner' });
    const poster = await w.addProject({ slug: 'poster', outputRoot: 'E:\\poster' });

    await w.move({ projectId: banner.id, workspaceId: work.id });
    expect(namesIn(w.projects, MAIN_WORKSPACE_ID)).toEqual(['poster']);
    await w.move({ projectId: poster.id, workspaceId: work.id });

    expect(namesIn(w.projects, MAIN_WORKSPACE_ID)).toEqual([DEFAULT_PROJECT_NAME]);
    expect(namesIn(w.projects, work.id).toSorted()).toEqual(
      ['banner', 'poster', DEFAULT_PROJECT_NAME].toSorted(),
    );
  });
});
