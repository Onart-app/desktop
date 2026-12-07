import { MAIN_WORKSPACE_ID, pathPairFromWindows } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeMemoryEventBus,
  makeMemoryGalleryStore,
  makeMemoryProjects,
  makeMemoryWorkspaces,
} from '../../testing/index.ts';
import { makeOutputRootJudge } from '../domain/output-root-policy.ts';
import { makeRelocateProject } from './relocate-project.ts';

import type { FramePaths } from './ports.ts';
import type { Project, ProjectId, Workspace } from '@onart/contracts';

const OLD = 'E:\\old\\site\\banner';
const NEW = 'E:\\Fern\\site\\banner';
const GALLERY = 'E:\\gallery';
const TRASH = `${GALLERY}\\_trash`;

const project = (
  slug: string,
  id: ProjectId,
  root: string,
  workspaceId: Project['workspaceId'] = MAIN_WORKSPACE_ID,
): Project => ({
  id,
  slug,
  name: slug,
  workspaceId,
  outputRoot: pathPairFromWindows(root),
  createdAt: '2026-10-18T10:00:00.000Z',
});
const BANNER = project('banner', 'prj_aaaaaaaaaa', OLD);
const OTHER = project('other', 'prj_bbbbbbbbbb', 'E:\\old\\site\\other');

const workspaceOf = (id: Workspace['id'], name: string, position: number): Workspace => ({
  id,
  name,
  kind: 'normal',
  position,
  createdAt: '2026-10-18T10:00:00.000Z',
  icon: null,
  color: null,
  folder: null,
  storageRoot: null,
});

/** The sidecar of a frame whose files lie at `image` and `sidecar` (its stale or true `files`). */
const sidecarOf = (image: string, sidecar: string): string =>
  JSON.stringify({
    id: 'frm_1',
    files: { image: pathPairFromWindows(image), sidecar: pathPairFromWindows(sidecar) },
  });
const frame = (root: string, name: string): FramePaths => ({
  image: `${root}\\${name}.png`,
  sidecar: `${root}\\${name}.json`,
});

interface Options {
  busy?: boolean;
  /** The files on the disk (path → text): the new place holds what the user moved. */
  disk?: Record<string, string>;
  frames?: FramePaths[];
  writeFails?: string;
  /** The user's own place of a second workspace. */
  place?: string;
}

const setup = (options: Options = {}) => {
  const workspaces = makeMemoryWorkspaces([
    {
      id: 'wsp_0000000009',
      name: 'Сеанс',
      kind: 'anonymous',
      position: 9,
      createdAt: '2026-10-18T10:00:00.000Z',
      icon: null,
      color: null,
      folder: null,
      storageRoot: null,
    },
    ...(options.place === undefined
      ? []
      : [
          {
            ...workspaceOf('wsp_0000000002', 'Робота', 1),
            storageRoot: pathPairFromWindows(options.place),
          },
        ]),
  ]);
  const projects = makeMemoryProjects();
  projects.insert({ ...BANNER });
  projects.insert({ ...OTHER });
  projects.insert(
    project('session', 'prj_cccccccccc', 'E:\\data\\anonymous\\x\\frames', 'wsp_0000000009'),
  );
  const bus = makeMemoryEventBus(makeFixedClock('2026-10-18T12:00:00.000Z'));
  const store = makeMemoryGalleryStore();
  store.frames.set(BANNER.id, options.frames ?? []);
  const disk = new Map(
    Object.entries(options.disk ?? {}).map(([path, text]) => [path.toLowerCase(), text]),
  );
  const calls: string[] = [];
  // the memory store's `rebaseAll` moves the project rows the way SQLite does
  const rebaseAll = store.rebaseAll.bind(store);
  store.rebaseAll = (rebase) => {
    calls.push('rebaseAll');
    for (const row of projects.rows) {
      const moved = rebase(row.outputRoot.win);
      if (moved !== undefined) {
        row.outputRoot = pathPairFromWindows(moved);
      }
    }
    for (const [id, rows] of store.frames) {
      store.frames.set(
        id,
        rows.map((row) => ({
          image: rebase(row.image) ?? row.image,
          sidecar: rebase(row.sidecar) ?? row.sidecar,
        })),
      );
    }
    return rebaseAll(rebase);
  };
  const relocate = makeRelocateProject({
    projects,
    workspaces,
    store,
    files: {
      readText: (path) => Promise.resolve(disk.get(path.toLowerCase())),
      writeText: (path, text) => {
        if (options.writeFails !== undefined && path.includes(options.writeFails)) {
          return Promise.reject(new Error('locked'));
        }
        disk.set(path.toLowerCase(), text);
        return Promise.resolve();
      },
    },
    exists: (path) => disk.has(path.toLowerCase()),
    bus,
    busy: () => options.busy ?? false,
    judge: makeOutputRootJudge({
      folders: [{ path: 'E:\\engine', what: "the engine's folder" }],
      drives: ['C:'],
    }),
    trash: () => TRASH,
    gallery: () => GALLERY,
    locked: (id, work) => {
      calls.push(`locked ${id}`);
      return work();
    },
  });
  return { relocate, projects, bus, store, disk, calls };
};

describe('relocateProject', () => {
  it('moves the root, reports the found frames, rewrites the sidecars at the new place and publishes project.updated', async () => {
    const frames = [frame(OLD, 'a'), frame(OLD, 'b'), frame(`${OLD}\\_trash`, 'c')];
    const disk = {
      [`${NEW}\\a.png`]: 'png',
      [`${NEW}\\a.json`]: sidecarOf(`${OLD}\\a.png`, `${OLD}\\a.json`),
      [`${NEW}\\_trash\\c.png`]: 'png',
    };
    const { relocate, projects, bus, store, disk: files, calls } = setup({ frames, disk });
    store.sidecars = [`${NEW}\\a.json`, `${NEW}\\b.json`, 'E:\\elsewhere\\z.json'];

    const result = await relocate({ id: BANNER.id, outputRoot: NEW });

    expect(result).toMatchObject({ frames: 3, found: 2, sidecars: 1, failedSidecars: [] });
    expect(result.project.outputRoot.win).toBe(NEW);
    expect(projects.findById(BANNER.id)?.outputRoot.win).toBe(NEW);
    expect(projects.findById(OTHER.id)?.outputRoot.win).toBe(OTHER.outputRoot.win);
    expect(calls).toEqual([`locked ${BANNER.id}`, 'rebaseAll']);
    expect(store.rebased[0]?.(`${OLD}\\_trash\\x.png`)).toBe(`${NEW}\\_trash\\x.png`);
    expect(store.rebased[0]?.('E:\\old\\site\\other\\x.png')).toBeUndefined();
    expect(JSON.parse(files.get(`${NEW}\\a.json`.toLowerCase()) ?? '{}')).toMatchObject({
      files: { image: { win: `${NEW}\\a.png` }, sidecar: { win: `${NEW}\\a.json` } },
    });
    expect(bus.events.map((event) => event.type)).toEqual(['project.updated']);
  });

  it('counts only frames under the old root, and moves the rows although some files are missing', async () => {
    const frames = [frame(OLD, 'a'), frame('E:\\gallery\\_trash', 'shared')];
    const { relocate, store } = setup({ frames, disk: { [`${NEW}\\a.png`]: 'png' } });

    const result = await relocate({ id: BANNER.id, outputRoot: NEW });

    expect(result).toMatchObject({ frames: 1, found: 1 });
    expect(store.rebased).toHaveLength(1);
  });

  it('counts a sidecar it could not write and tries nothing else again', async () => {
    const disk = {
      [`${NEW}\\a.png`]: 'png',
      [`${NEW}\\a.json`]: sidecarOf(`${OLD}\\a.png`, `${OLD}\\a.json`),
    };
    const { relocate, store } = setup({ frames: [frame(OLD, 'a')], disk, writeFails: 'a.json' });
    store.sidecars = [`${NEW}\\a.json`];

    const result = await relocate({ id: BANNER.id, outputRoot: NEW });

    expect(result).toMatchObject({ sidecars: 0, failedSidecars: [`${NEW}\\a.json`] });
  });

  it('refuses a folder that holds none of its frames, and moves nothing', async () => {
    const { relocate, store, projects, bus } = setup({ frames: [frame(OLD, 'a')] });

    await expect(relocate({ id: BANNER.id, outputRoot: NEW })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'no-files', frames: 1 },
    });
    expect(store.rebased).toEqual([]);
    expect(projects.findById(BANNER.id)?.outputRoot.win).toBe(OLD);
    expect(bus.events).toEqual([]);
  });

  it('takes the last change back with `undo` although the old folder holds no files, and only that change', async () => {
    const frames = [frame(OLD, 'a'), frame(OLD, 'b')];
    const { relocate, projects } = setup({ frames, disk: { [`${NEW}\\a.png`]: 'png' } });
    const back = { id: BANNER.id, outputRoot: OLD };

    await relocate({ id: BANNER.id, outputRoot: NEW });
    await expect(relocate(back)).rejects.toMatchObject({ details: { reason: 'no-files' } });
    await expect(
      relocate({ id: BANNER.id, outputRoot: 'E:\\elsewhere', undo: true }),
    ).rejects.toMatchObject({ details: { reason: 'no-files' } });

    const undone = await relocate({ ...back, undo: true });

    expect(undone).toMatchObject({ frames: 2, found: 0 });
    expect(projects.findById(BANNER.id)?.outputRoot.win).toBe(OLD);
  });

  it('takes a project with no frame under its root on the user’s word', async () => {
    const { relocate } = setup();

    const result = await relocate({ id: BANNER.id, outputRoot: NEW });

    expect(result).toMatchObject({ frames: 0, found: 0 });
    expect(result.project.outputRoot.win).toBe(NEW);
  });

  it.each([
    ['another project’s root', 'E:\\old\\site\\other', 'overlap'],
    ['a folder holding another project', 'E:\\old\\site', 'overlap'],
    ['a folder inside another project', 'E:\\old\\site\\other\\deeper', 'overlap'],
    ['the studio trash', TRASH, 'overlap'],
    ['the gallery that holds the trash', 'E:\\gallery', 'overlap'],
    ['a folder the judge refuses', 'E:\\engine\\home', 'inside'],
    ['the system drive', 'C:\\frames', 'system-drive'],
  ])('refuses %s', async (_name, root, reason) => {
    const { relocate, store } = setup({
      disk: { [`${root}\\a.png`]: 'png' },
      frames: [frame(OLD, 'a')],
    });

    await expect(relocate({ id: BANNER.id, outputRoot: root })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason },
    });
    expect(store.rebased).toEqual([]);
  });

  it('refuses a root that equals or holds a workspace’s place, and takes one inside it', async () => {
    const place = 'E:\\Fern\\place';
    const inside = `${place}\\banner`;
    const disk = { [`${inside}\\a.png`]: 'png' };
    const { relocate, store } = setup({ place, disk, frames: [frame(OLD, 'a')] });

    for (const root of [place, 'E:\\Fern', GALLERY]) {
      await expect(relocate({ id: BANNER.id, outputRoot: root })).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        details: { reason: 'overlap' },
      });
    }
    expect(store.rebased).toEqual([]);

    const moved = await relocate({ id: BANNER.id, outputRoot: inside });

    expect(moved.project.outputRoot.win).toBe(inside);
  });

  it('refuses an old root that meets another project’s, from the old side', async () => {
    const { relocate, projects, store } = setup();
    projects.rows[0] = {
      ...BANNER,
      outputRoot: pathPairFromWindows('E:\\old\\site'),
    };

    await expect(relocate({ id: BANNER.id, outputRoot: 'E:\\somewhere' })).rejects.toMatchObject({
      details: { reason: 'overlap' },
    });
    expect(store.rebased).toEqual([]);
  });

  it('refuses the anonymous session’s project, a busy project and an unknown one', async () => {
    await expect(setup().relocate({ id: 'prj_cccccccccc', outputRoot: NEW })).rejects.toMatchObject(
      {
        code: 'CONFLICT',
        details: { reason: 'anonymous' },
      },
    );
    await expect(
      setup({ busy: true }).relocate({ id: BANNER.id, outputRoot: NEW }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    await expect(setup().relocate({ id: 'prj_zzzzzzzzzz', outputRoot: NEW })).rejects.toMatchObject(
      {
        code: 'NOT_FOUND',
      },
    );
  });

  it('with the current root rewrites only the sidecars, each one’s files set from its row', async () => {
    const frames = [frame(OLD, 'a'), frame(OLD, 'b')];
    const disk = {
      [`${OLD}\\a.png`]: 'png',
      [`${OLD}\\a.json`]: sidecarOf('E:\\gone\\a.png', 'E:\\gone\\a.json'),
      [`${OLD}\\b.json`]: sidecarOf(`${OLD}\\b.png`, `${OLD}\\b.json`),
    };
    const { relocate, store, bus, disk: files } = setup({ frames, disk });

    const first = await relocate({ id: BANNER.id, outputRoot: `${OLD}\\` });
    const again = await relocate({ id: BANNER.id, outputRoot: OLD });

    expect(first).toMatchObject({ frames: 2, found: 1, sidecars: 1 });
    expect(again).toMatchObject({ sidecars: 0 });
    expect(store.rebased).toEqual([]);
    expect(bus.events).toEqual([]);
    expect(JSON.parse(files.get(`${OLD}\\a.json`.toLowerCase()) ?? '{}')).toMatchObject({
      files: { image: { win: `${OLD}\\a.png` }, sidecar: { win: `${OLD}\\a.json` } },
    });
  });
});
