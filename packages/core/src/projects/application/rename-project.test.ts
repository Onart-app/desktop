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
import { makeRenameProject } from './rename-project.ts';

const setup = async () => {
  const projects = makeMemoryProjects();
  const workspaces = makeMemoryWorkspaces();
  const clock = makeFixedClock('2026-10-18T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const add = makeAddProject({
    projects,
    workspaces,
    ids: makeSequentialIds(),
    clock,
    bus,
    outputRootPolicy: makeOutputRootPolicy({ drives: ['C:'], folders: [] }),
    ...MEMORY_PLACE,
  });
  const banner = await add({ slug: 'banner', name: 'Banner', outputRoot: 'E:\\gallery\\banner' });
  const sandbox = await add({ slug: 'sandbox', outputRoot: 'E:\\data\\sandbox' });
  bus.events.length = 0;
  return {
    projects,
    bus,
    banner,
    sandbox,
    rename: makeRenameProject({ projects, workspaces, bus }),
  };
};

describe('renameProject', () => {
  it('changes the name only, stores it and publishes project.updated', async () => {
    const { rename, projects, bus, banner } = await setup();

    const next = await rename({ id: banner.id, name: 'Logo' });

    expect(next).toEqual({ ...banner, name: 'Logo' });
    expect(projects.findById(banner.id)).toEqual(next);
    expect(next.slug).toBe('banner');
    expect(next.outputRoot).toEqual(banner.outputRoot);
    expect(bus.events.map((event) => [event.type, event.data])).toEqual([
      ['project.updated', next],
    ]);
  });

  it('trims the name', async () => {
    const { rename, banner } = await setup();
    expect((await rename({ id: banner.id, name: '  Logo  ' })).name).toBe('Logo');
  });

  it('answers the project and sends nothing when the name is the same', async () => {
    const { rename, bus, banner } = await setup();
    expect(await rename({ id: banner.id, name: ' Banner ' })).toEqual(banner);
    expect(bus.events).toEqual([]);
  });

  it('refuses a name another project has, in any letter case, with the typed reason', async () => {
    const { rename, projects, bus, banner } = await setup();
    await expect(rename({ id: banner.id, name: 'SANDBOX' })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'name-taken' },
    });
    expect(projects.findById(banner.id)?.name).toBe('Banner');
    expect(bus.events).toEqual([]);
  });

  it('lets a project change only its own letter case', async () => {
    const { rename, banner } = await setup();
    expect((await rename({ id: banner.id, name: 'BANNER' })).name).toBe('BANNER');
  });

  it('refuses an empty name for an in-process caller', async () => {
    const { rename, banner } = await setup();
    await expect(rename({ id: banner.id, name: '   ' })).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('answers NOT_FOUND for an unknown or closed project', async () => {
    const { rename, projects, banner } = await setup();
    await expect(rename({ id: 'prj_zzzzzzzzzz', name: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    projects.close(banner.id);
    await expect(rename({ id: banner.id, name: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('renames the sandbox and keeps its slug', async () => {
    const { rename, sandbox } = await setup();
    const next = await rename({ id: sandbox.id, name: 'Playground' });
    expect(next).toMatchObject({ name: 'Playground', slug: 'sandbox' });
  });
});
