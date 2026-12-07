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
import { makePinProject } from './pin-project.ts';

const setup = async () => {
  const projects = makeMemoryProjects();
  const clock = makeFixedClock('2026-10-19T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const add = makeAddProject({
    projects,
    workspaces: makeMemoryWorkspaces(),
    ids: makeSequentialIds(),
    clock,
    bus,
    outputRootPolicy: makeOutputRootPolicy({ drives: ['C:'], folders: [] }),
    ...MEMORY_PLACE,
  });
  const banner = await add({ slug: 'banner', outputRoot: 'E:\\gallery\\banner' });
  bus.events.length = 0;
  return { projects, bus, banner, pin: makePinProject({ projects, clock, bus }) };
};

describe('pinProject', () => {
  it('pins with the clock time, stores it and publishes project.updated', async () => {
    const { pin, projects, bus, banner } = await setup();

    const next = await pin({ id: banner.id, pinned: true });

    expect(next).toEqual({ ...banner, pinnedAt: '2026-10-19T12:00:00.000Z' });
    expect(projects.findById(banner.id)).toEqual(next);
    expect(bus.events.map((event) => [event.type, event.data])).toEqual([
      ['project.updated', next],
    ]);
  });

  it('unpins and publishes', async () => {
    const { pin, projects, bus, banner } = await setup();
    await pin({ id: banner.id, pinned: true });
    bus.events.length = 0;

    const next = await pin({ id: banner.id, pinned: false });

    expect(next).toEqual(banner);
    expect(projects.findById(banner.id)?.pinnedAt).toBeUndefined();
    expect(bus.events).toHaveLength(1);
  });

  it('answers the project and sends nothing when the state is the same', async () => {
    const { pin, bus, banner } = await setup();
    expect(await pin({ id: banner.id, pinned: false })).toEqual(banner);
    const pinned = await pin({ id: banner.id, pinned: true });
    bus.events.length = 0;
    expect(await pin({ id: banner.id, pinned: true })).toEqual(pinned);
    expect(bus.events).toEqual([]);
  });

  it('refuses an unknown project and a closed one with NOT_FOUND', async () => {
    const { pin, projects, banner } = await setup();
    await expect(pin({ id: 'prj_nope', pinned: true })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    projects.close(banner.id);
    await expect(pin({ id: banner.id, pinned: true })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
