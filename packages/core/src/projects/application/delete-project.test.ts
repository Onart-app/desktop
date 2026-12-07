import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeFixedClock, makeMemoryEventBus, makeMemoryProjects } from '../../testing/index.ts';
import { makeDeleteProject } from './delete-project.ts';

import type { Project, ProjectId } from '@onart/contracts';

const project = (slug: string, id: ProjectId): Project => ({
  id,
  slug,
  name: slug,
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: `E:\\gallery\\${slug}`, wsl: `/mnt/e/gallery/${slug}` },
  createdAt: '2026-10-18T10:00:00.000Z',
});
const BANNER = project('banner', 'prj_aaaaaaaaaa');
const SANDBOX = project('sandbox', 'prj_bbbbbbbbbb');

interface Options {
  busy?: () => boolean;
  holds?: () => boolean;
  removeFiles?: (project: Project) => Promise<{ frames: number; assets: number; kept: number }>;
}

const setup = (options: Options = {}) => {
  const projects = makeMemoryProjects();
  projects.insert(BANNER);
  projects.insert(SANDBOX);
  const bus = makeMemoryEventBus(makeFixedClock('2026-10-18T12:00:00.000Z'));
  const calls: string[] = [];
  const seen: { list: string[]; byId: boolean; bySlug: boolean }[] = [];
  const remove = projects.remove.bind(projects);
  projects.remove = (id) => {
    calls.push(`remove ${id}`);
    remove(id);
  };
  const deleteProject = makeDeleteProject({
    projects,
    bus,
    clock: makeFixedClock('2026-10-18T12:00:00.000Z'),
    busy: options.busy ?? (() => false),
    holds: options.holds ?? (() => false),
    quiet: async (id, work) => {
      calls.push(`quiet ${id}`);
      await Promise.resolve();
      return work();
    },
    removeFiles:
      options.removeFiles ??
      ((target) => {
        calls.push(`files ${target.id}`);
        seen.push({
          list: projects.list().map((one) => one.slug),
          byId: projects.findById(target.id) !== undefined,
          bySlug: projects.findBySlug(target.slug) !== undefined,
        });
        return Promise.resolve({ frames: 3, assets: 1, kept: 0 });
      }),
  });
  return { projects, bus, calls, seen, deleteProject };
};

describe('deleteProject', () => {
  it('closes the project, removes its files, then its rows, and publishes project.deleted', async () => {
    const { deleteProject, projects, bus, calls } = setup();

    const result = await deleteProject({ id: BANNER.id });

    expect(result).toEqual({ id: BANNER.id, frames: 3, assets: 1 });
    expect(calls).toEqual([`quiet ${BANNER.id}`, `files ${BANNER.id}`, `remove ${BANNER.id}`]);
    expect(projects.rows.map((row) => row.slug)).toEqual(['sandbox']);
    expect(bus.events.map((event) => [event.type, event.data])).toEqual([
      ['project.deleted', { id: BANNER.id, frames: 3, assets: 1 }],
    ]);
  });

  it('keeps a tombstone instead of the rows when trashed frames stay: hidden, its slug free again', async () => {
    const { deleteProject, projects, calls } = setup({
      removeFiles: () => Promise.resolve({ frames: 1, assets: 0, kept: 2 }),
    });

    const result = await deleteProject({ id: BANNER.id });

    expect(result).toEqual({ id: BANNER.id, frames: 1, assets: 0 });
    expect(calls).not.toContain(`remove ${BANNER.id}`);
    expect(projects.findTombstone(BANNER.id)).toMatchObject({
      name: 'banner',
      slug: `~deleted-${BANNER.id}`,
    });
    expect(projects.list().map((one) => one.slug)).toEqual(['sandbox']);
    expect(projects.findBySlug('banner')).toBeUndefined();
  });

  it('hides the project from list, findById and findBySlug while its files are removed', async () => {
    const { deleteProject, seen } = setup();
    await deleteProject({ id: BANNER.id });
    expect(seen).toEqual([{ list: ['sandbox'], byId: false, bySlug: false }]);
  });

  it('deletes the sandbox like any other project', async () => {
    const { deleteProject, calls, projects } = setup();
    await expect(deleteProject({ id: SANDBOX.id })).resolves.toEqual({
      id: SANDBOX.id,
      frames: 3,
      assets: 1,
    });
    expect(calls).toEqual([`quiet ${SANDBOX.id}`, `files ${SANDBOX.id}`, `remove ${SANDBOX.id}`]);
    expect(projects.rows.map((row) => row.slug)).toEqual(['banner']);
  });

  it('with ifEmpty deletes only a project that holds nothing: one that holds something stays open, with nothing removed', async () => {
    const holding = setup({ holds: () => true });

    await expect(holding.deleteProject({ id: BANNER.id, ifEmpty: true })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'not-empty' },
    });
    expect(holding.calls).toEqual([`quiet ${BANNER.id}`]);
    expect(holding.projects.findById(BANNER.id)).toBeDefined();

    const empty = setup();
    await expect(empty.deleteProject({ id: BANNER.id, ifEmpty: true })).resolves.toMatchObject({
      id: BANNER.id,
    });
    expect(empty.projects.findById(BANNER.id)).toBeUndefined();
  });

  it('refuses a busy project and removes nothing', async () => {
    const { deleteProject, calls, projects, bus } = setup({ busy: () => true });
    await expect(deleteProject({ id: BANNER.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    expect(calls).toEqual([`quiet ${BANNER.id}`]);
    expect(projects.closed.size).toBe(0);
    expect(bus.events).toEqual([]);
  });

  it('answers NOT_FOUND for an unknown project', async () => {
    const { deleteProject } = setup();
    await expect(deleteProject({ id: 'prj_zzzzzzzzzz' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('reopens the project and passes the error on when removing the files fails', async () => {
    const { deleteProject, projects, bus, calls } = setup({
      removeFiles: () => Promise.reject(new Error('locked')),
    });
    await expect(deleteProject({ id: BANNER.id })).rejects.toThrow('locked');
    expect(projects.closed.size).toBe(0);
    expect(projects.findById(BANNER.id)).toEqual(BANNER);
    expect(calls).not.toContain(`remove ${BANNER.id}`);
    expect(bus.events).toEqual([]);
  });

  it('reopens the project and refuses when a job appeared while the files went', async () => {
    let jobs = false;
    const { deleteProject, projects, bus, calls } = setup({
      busy: () => jobs,
      removeFiles: () => {
        jobs = true;
        return Promise.resolve({ frames: 1, assets: 0, kept: 0 });
      },
    });
    await expect(deleteProject({ id: BANNER.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'busy' },
    });
    expect(projects.findById(BANNER.id)).toEqual(BANNER);
    expect(calls).not.toContain(`remove ${BANNER.id}`);
    expect(bus.events).toEqual([]);
  });

  it('reopens the project when its rows cannot be removed', async () => {
    const { deleteProject, projects, bus } = setup();
    projects.remove = () => {
      throw new Error('disk full');
    };
    await expect(deleteProject({ id: BANNER.id })).rejects.toThrow('disk full');
    expect(projects.findById(BANNER.id)).toEqual(BANNER);
    expect(bus.events).toEqual([]);
  });

  it('awaits quiet before it looks at the project', async () => {
    const order: string[] = [];
    const projects = makeMemoryProjects();
    projects.insert(BANNER);
    const findById = projects.findById.bind(projects);
    projects.findById = (id) => {
      order.push('find');
      return findById(id);
    };
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const deleteProject = makeDeleteProject({
      projects,
      bus: makeMemoryEventBus(makeFixedClock('2026-10-18T12:00:00.000Z')),
      clock: makeFixedClock('2026-10-18T12:00:00.000Z'),
      busy: () => false,
      holds: () => false,
      quiet: async (_id, work) => {
        order.push('wait');
        await gate;
        return work();
      },
      removeFiles: () => Promise.resolve({ frames: 0, assets: 0, kept: 0 }),
    });

    const deleting = deleteProject({ id: BANNER.id });
    await Promise.resolve();
    expect(order).toEqual(['wait']);
    release();
    await deleting;

    expect(order).toEqual(['wait', 'find']);
  });

  it('answers NOT_FOUND to a second delete of the same id while the first runs', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { deleteProject } = setup({
      removeFiles: async () => {
        await gate;
        return { frames: 0, assets: 0, kept: 0 };
      },
    });

    const first = deleteProject({ id: BANNER.id });
    await new Promise((resolve) => setTimeout(resolve, 5));
    await expect(deleteProject({ id: BANNER.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    release();
    await expect(first).resolves.toMatchObject({ id: BANNER.id });
  });
});
