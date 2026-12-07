import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryProjects,
  makeMemoryWorkspaces,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeOutputRootJudge, makeOutputRootPolicy } from '../domain/output-root-policy.ts';
import { makeAddProject } from './add-project.ts';
import { makeAddWorkspace, makeRenameWorkspace } from './workspaces.ts';
import { makeEnsureWorkspaceFolders, makeSetWorkspaceStorage } from './workspace-storage.ts';

import type { Project, Workspace } from '@onart/contracts';

const GALLERY = 'E:\\gallery';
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

/** No empty project for a new workspace: these tests count the projects they add themselves. */
const none = (): Promise<undefined> => Promise.resolve(undefined);

interface Options {
  /** Folders that exist on the disk and hold something. */
  occupied?: readonly string[];
}

const setup = ({ occupied = [] }: Options = {}) => {
  const clock = makeFixedClock('2026-10-30T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects();
  const workspaces = makeMemoryWorkspaces([SESSION]);
  const deps = { workspaces, projects, ids: makeSequentialIds(), clock, bus };
  const rules = { drives: ['C:'], folders: [{ path: 'F:\\models', what: 'a model folder' }] };
  const place = {
    gallery: () => GALLERY,
    occupied: (folder: string) => occupied.includes(folder),
  };
  return {
    bus,
    projects,
    workspaces,
    addWorkspace: makeAddWorkspace({ ...deps, gallery: place.gallery, ensureCollection: none }),
    renameWorkspace: makeRenameWorkspace(deps),
    ensureFolders: makeEnsureWorkspaceFolders({ workspaces, projects, gallery: place.gallery }),
    addProject: makeAddProject({
      ...deps,
      ...place,
      outputRootPolicy: makeOutputRootPolicy(rules),
    }),
    setStorage: makeSetWorkspaceStorage({
      workspaces,
      projects,
      bus,
      judge: makeOutputRootJudge(rules),
    }),
  };
};

const detailsOf = async (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => undefined,
    (error: unknown) => {
      const { code, details } = error as { code: string; details?: Record<string, unknown> };
      return { code, ...details };
    },
  );

const rootOf = (project: Project): string => project.outputRoot.win;

describe("a workspace's default folder", () => {
  it('is made from its name once, numbered past the other workspaces and the folders of projects in the gallery, and kept on a rename', async () => {
    const { addWorkspace, renameWorkspace, projects } = setup();
    projects.insert({
      id: 'prj_aaaaaaaaaa',
      slug: 'robota',
      name: 'robota',
      workspaceId: MAIN_WORKSPACE_ID,
      outputRoot: pathPairFromWindows(`${GALLERY}\\robota`),
      createdAt: '2026-10-01T00:00:00.000Z',
    });

    const work = await addWorkspace({ name: 'Робота' });
    const again = await addWorkspace({ name: 'робота!' });
    const renamed = await renameWorkspace({ id: work.id, name: 'Особисте' });

    expect(work.folder).toBe('robota-2');
    expect(again.folder).toBe('robota-3');
    expect(renamed.folder).toBe('robota-2');
    expect(work.storageRoot).toBeNull();
  });

  it('is given at the start to each normal workspace that has none, never to the session, and only once', () => {
    const { ensureFolders, workspaces } = setup();

    expect(ensureFolders()).toBe(1);
    expect(ensureFolders()).toBe(0);
    expect(workspaces.findById(MAIN_WORKSPACE_ID)?.folder).toBe('main');
    expect(workspaces.findById(SESSION.id)?.folder).toBeNull();
  });
});

describe('projects.add without a root', () => {
  it("makes the folder in the workspace's place: the default subfolder, else the user's own folder", async () => {
    const { addWorkspace, addProject, setStorage } = setup();
    const work = await addWorkspace({ name: 'Робота' });
    const fern = await addWorkspace({ name: 'Fern' });
    await setStorage({ id: fern.id, root: 'E:\\Fern\\' });

    const one = await addProject({ slug: 'banner', workspaceId: work.id });
    const two = await addProject({ slug: 'poster', workspaceId: fern.id });

    expect(rootOf(one)).toBe(`${GALLERY}\\robota\\banner`);
    expect(rootOf(two)).toBe('E:\\Fern\\poster');
  });

  it("takes the first free <slug>-2 when the folder is another project's (a deleted one's too) or holds something", async () => {
    const { addWorkspace, addProject, projects } = setup({
      occupied: [`${GALLERY}\\robota\\poster`],
    });
    const work = await addWorkspace({ name: 'Робота' });
    const banner = await addProject({ slug: 'banner', workspaceId: work.id });
    projects.bury(banner.id, '2026-10-30T12:00:00.000Z');

    const again = await addProject({ slug: 'banner', workspaceId: work.id });
    const poster = await addProject({ slug: 'poster', workspaceId: work.id });
    // a root inside the folder that has no files on the disk yet: the new project would hold it
    await addProject({ slug: 'inner', outputRoot: `${GALLERY}\\robota\\sheet\\inner` });
    const sheet = await addProject({ slug: 'sheet', workspaceId: work.id });

    expect(rootOf(again)).toBe(`${GALLERY}\\robota\\banner-2`);
    expect(rootOf(poster)).toBe(`${GALLERY}\\robota\\poster-2`);
    expect(rootOf(sheet)).toBe(`${GALLERY}\\robota\\sheet-2`);
  });

  it('judges the made folder like a given one', async () => {
    const { addWorkspace, addProject, workspaces } = setup();
    const work = await addWorkspace({ name: 'Робота' });
    workspaces.setStorage(work.id, pathPairFromWindows('C:\\data'));

    expect(await detailsOf(addProject({ slug: 'banner', workspaceId: work.id }))).toMatchObject({
      code: 'INVALID_INPUT',
    });
  });
});

describe('workspaces.setStorage', () => {
  it('sets the place, goes back to the default, and answers the same place without an event', async () => {
    const { addWorkspace, setStorage, bus } = setup();
    const work = await addWorkspace({ name: 'Робота' });
    bus.events.length = 0;

    const own = await setStorage({ id: work.id, root: 'E:\\Fern' });
    expect(own.storageRoot?.win).toBe('E:\\Fern');
    expect(bus.events.map((event) => event.type)).toEqual(['workspace.changed']);
    expect(await setStorage({ id: work.id, root: 'e:\\fern\\' })).toEqual(own);
    expect(bus.events).toHaveLength(1);
    expect((await setStorage({ id: work.id, root: null })).storageRoot).toBeNull();
    expect(bus.events).toHaveLength(2);
    expect(await setStorage({ id: work.id, root: null })).toMatchObject({ storageRoot: null });
    expect(bus.events).toHaveLength(2);
  });

  it('may hold project roots, but lies in no project, and passes the folder judge', async () => {
    const { addWorkspace, addProject, setStorage } = setup();
    const work = await addWorkspace({ name: 'Робота' });
    await addProject({ slug: 'banner', outputRoot: 'E:\\Fern\\banner' });

    expect((await setStorage({ id: work.id, root: 'E:\\Fern' })).storageRoot?.win).toBe('E:\\Fern');
    expect(
      await detailsOf(setStorage({ id: work.id, root: 'E:\\Fern\\banner\\sub' })),
    ).toMatchObject({ code: 'INVALID_INPUT', reason: 'overlap' });
    expect(await detailsOf(setStorage({ id: work.id, root: 'C:\\x' }))).toMatchObject({
      reason: 'system-drive',
    });
    expect(await detailsOf(setStorage({ id: work.id, root: 'F:\\models\\x' }))).toMatchObject({
      reason: 'inside',
    });
  });

  it('refuses the anonymous session and an unknown workspace', async () => {
    const { setStorage } = setup();

    expect(await detailsOf(setStorage({ id: SESSION.id, root: 'E:\\x' }))).toMatchObject({
      code: 'CONFLICT',
      reason: 'anonymous',
    });
    expect(await detailsOf(setStorage({ id: 'wsp_nowhere000', root: null }))).toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
