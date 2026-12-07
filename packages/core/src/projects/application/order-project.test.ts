/** `projects.order` and the places the other project actions take over the fakes. */
import { describe, expect, it } from 'vitest';

import {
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
import { makeOrderProject } from './order-project.ts';
import { makePinProject } from './pin-project.ts';
import { makeAddWorkspace, makeMoveProject } from './workspaces.ts';

/** No empty project for a new workspace: these tests count the projects they add themselves. */
const none = (): Promise<undefined> => Promise.resolve(undefined);

const setup = async () => {
  const clock = makeFixedClock('2026-10-29T12:00:00.000Z');
  const bus = makeMemoryEventBus(clock);
  const projects = makeMemoryProjects();
  const workspaces = makeMemoryWorkspaces();
  const deps = { workspaces, projects, ids: makeSequentialIds(), clock, bus };
  const add = makeAddProject({
    ...deps,
    outputRootPolicy: makeOutputRootPolicy({ drives: ['C:'], folders: [] }),
    ...MEMORY_PLACE,
  });
  const list = makeListProjects({ projects, activity: makeMemoryActivity(), workspaces });
  // added a, b, c, d: the panel shows d, c, b, a (a new project is first)
  const made: Record<string, Awaited<ReturnType<typeof add>>> = {};
  for (const slug of ['a', 'b', 'c', 'd']) {
    made[slug] = await add({ slug, outputRoot: `E:\\gallery\\${slug}` });
  }
  bus.events.length = 0;
  return {
    bus,
    made,
    id: (slug: string) => made[slug]?.id ?? 'prj_missing',
    slugs: async () => (await list()).map((entry) => entry.slug),
    order: makeOrderProject({ projects, clock, bus }),
    pin: makePinProject({ projects, clock, bus }),
    addWorkspace: makeAddWorkspace({ ...deps, ...MEMORY_PLACE, ensureCollection: none }),
    move: makeMoveProject(deps),
    projects,
  };
};

describe('a new project and the menu pin', () => {
  it('puts a new project first, a menu pin last among the pinned and an unpin first under them', async () => {
    const s = await setup();
    expect(await s.slugs()).toEqual(['d', 'c', 'b', 'a']);

    await s.pin({ id: s.id('a'), pinned: true });
    await s.pin({ id: s.id('c'), pinned: true });
    expect(await s.slugs()).toEqual(['a', 'c', 'd', 'b']);

    await s.pin({ id: s.id('a'), pinned: false });
    expect(await s.slugs()).toEqual(['c', 'a', 'd', 'b']);
  });
});

describe('orderProject', () => {
  it('places a project first, last, before or after another of its section, and publishes project.updated', async () => {
    const s = await setup();
    await s.order({ id: s.id('a'), pinned: false, to: 'first' });
    expect(await s.slugs()).toEqual(['a', 'd', 'c', 'b']);
    await s.order({ id: s.id('a'), pinned: false, to: 'last' });
    expect(await s.slugs()).toEqual(['d', 'c', 'b', 'a']);
    await s.order({ id: s.id('a'), pinned: false, before: s.id('c') });
    expect(await s.slugs()).toEqual(['d', 'a', 'c', 'b']);
    await s.order({ id: s.id('d'), pinned: false, after: s.id('c') });
    expect(await s.slugs()).toEqual(['a', 'c', 'd', 'b']);
    expect(s.bus.events.map((event) => event.type)).toEqual(Array(4).fill('project.updated'));
  });

  it('answers a project already where it was asked to be and sends nothing', async () => {
    const s = await setup();
    const kept = await s.order({ id: s.id('d'), pinned: false, to: 'first' });
    expect(kept.slug).toBe('d');
    await s.order({ id: s.id('c'), pinned: false, after: s.id('d') });
    expect(s.bus.events).toEqual([]);

    // the first of «Проєкти» stays in place while pinned projects hold higher places than it
    await s.pin({ id: s.id('a'), pinned: true });
    s.bus.events.length = 0;
    await s.order({ id: s.id('d'), pinned: false, to: 'first' });
    expect(s.bus.events).toEqual([]);
  });

  it('pins by a drop into «Закріплені» at the place asked, and unpins by a drop among the rest', async () => {
    const s = await setup();
    await s.pin({ id: s.id('a'), pinned: true });
    await s.pin({ id: s.id('b'), pinned: true });
    expect(await s.slugs()).toEqual(['a', 'b', 'd', 'c']);

    // c is dropped into the pinned block, between a and b
    const pinned = await s.order({ id: s.id('c'), pinned: true, after: s.id('a') });
    expect(pinned.pinnedAt).toBe('2026-10-29T12:00:00.000Z');
    expect(await s.slugs()).toEqual(['a', 'c', 'b', 'd']);

    // a is dropped out of it, after d
    const unpinned = await s.order({ id: s.id('a'), pinned: false, after: s.id('d') });
    expect(unpinned.pinnedAt).toBeUndefined();
    expect(await s.slugs()).toEqual(['c', 'b', 'd', 'a']);

    // the pinned block is reordered inside
    await s.order({ id: s.id('b'), pinned: true, to: 'first' });
    expect(await s.slugs()).toEqual(['b', 'c', 'd', 'a']);
  });

  it('refuses an anchor that is the project, in the other section, or in another workspace; an unknown project', async () => {
    const s = await setup();
    await s.pin({ id: s.id('a'), pinned: true });
    const second = await s.addWorkspace({ name: 'Робота' });
    await s.move({ projectId: s.id('d'), workspaceId: second.id });
    for (const input of [
      { id: s.id('b'), pinned: false, before: s.id('b') },
      { id: s.id('b'), pinned: false, before: s.id('a') },
      { id: s.id('b'), pinned: true, after: s.id('c') },
      { id: s.id('b'), pinned: false, after: s.id('d') },
    ]) {
      await expect(s.order(input)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    }
    await expect(
      s.order({ id: 'prj_9999999999', pinned: false, to: 'first' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      s.order({ id: s.id('b'), pinned: false, after: 'prj_9999999999' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // nothing was written by the refusals
    expect(s.bus.events.filter((event) => event.type === 'project.updated')).toHaveLength(2);
  });

  it('keeps the places per workspace: a project moved to another workspace is first there', async () => {
    const s = await setup();
    const second = await s.addWorkspace({ name: 'Робота' });
    await s.move({ projectId: s.id('b'), workspaceId: second.id });
    await s.move({ projectId: s.id('c'), workspaceId: second.id });
    const inSecond = s.projects.list().filter((p) => p.workspaceId === second.id);
    expect(inSecond.map((p) => p.slug)).toEqual(['b', 'c']);
    // c came last, so it is first in «Робота»; ordering there leaves «Основний» alone
    await s.order({ id: s.id('b'), pinned: false, to: 'first' });
    const places = s.projects.positions();
    const place = (slug: string) => places.get(s.id(slug)) ?? 0;
    expect(place('b')).toBeGreaterThan(place('c'));
    expect(place('d')).toBeGreaterThan(place('a'));
  });
});
