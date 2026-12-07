/**
 * `frames.order` and `projects.order` on a studio started on port 0 with its own data dir and the
 * stub engine: the user's own order of a project's frames and of the panel, read back through the lists, with the events.
 */
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { CLIENT_HEADER, MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { generate, SEEDED_MAIN_NAME, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

const world = useProjectsWorld();

describe('frames.order', () => {
  it('reorders a project’s gallery and the grouped view, pages it in that order and announces frames.reordered', async () => {
    const { studio, client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const other = await client.projects.add({ slug: 'two', outputRoot: join(world.base, 'two') });
    const [a, b, c, d] = await generate(client, project, [1, 2, 3, 4]);
    const [x] = await generate(client, other, [5]);
    if (
      a === undefined ||
      b === undefined ||
      c === undefined ||
      d === undefined ||
      x === undefined
    ) {
      throw new Error('the stub made no frames');
    }
    const ids = async (): Promise<string[]> =>
      (await client.frames.list({ projectId: project.id, status: 'active' })).items.map(
        (item) => item.id,
      );
    // today’s order, newest first
    expect(await ids()).toEqual([d.id, c.id, b.id, a.id]);
    const seen = studio.events.bounds()?.newest ?? 0;

    const done = await client.frames.order({ frameIds: [a.id, b.id], to: 'first' });
    expect(done.items.map((item) => item.id)).toEqual([a.id, b.id]);
    expect(await ids()).toEqual([b.id, a.id, d.id, c.id]);
    await client.frames.order({ frameIds: [b.id], after: c.id });
    expect(await ids()).toEqual([a.id, d.id, c.id, b.id]);

    // the grouped view keeps one group per request, newest first: each run here made one card, so no group holds two
    const grouped = (await client.turns.list({ projectId: project.id })).items.flatMap((item) =>
      'turn' in item ? [item.frames.map((frame) => frame.id)] : [],
    );
    expect(grouped).toEqual([[d.id], [c.id], [b.id], [a.id]]);

    // a page by cursor keeps the order, and a bare row-id cursor of another list is refused
    const page = await client.frames.list({ projectId: project.id, limit: 2 });
    expect(page.items.map((item) => item.id)).toEqual([a.id, d.id]);
    const rest = await client.frames.list({
      projectId: project.id,
      limit: 2,
      cursor: page.nextCursor ?? '',
    });
    expect(rest.items.map((item) => item.id)).toEqual([c.id, b.id]);
    const byRow = (await client.frames.list({ limit: 1 })).nextCursor ?? '';
    expect(
      await refusalOf(client.frames.list({ projectId: project.id, cursor: byRow })),
    ).toMatchObject({
      code: 'INVALID_INPUT',
    });

    // a new frame is first, and a frame that comes back from the trash keeps the place it had
    const [e] = await generate(client, project, [6]);
    if (e === undefined) {
      throw new Error('the stub made no frame');
    }
    await client.frames.trash({ ids: [a.id] });
    await client.frames.restore({ ids: [a.id] });
    expect(await ids()).toEqual([e.id, a.id, d.id, c.id, b.id]);

    expect(
      studio.events
        .readAfter(seen)
        .filter((event) => event.type === 'frames.reordered')
        .map((event) => event.data),
    ).toEqual([{ projectId: project.id }, { projectId: project.id }]);

    // refusals: two projects, an unknown frame; an agent may order too
    expect(
      await refusalOf(client.frames.order({ frameIds: [a.id, x.id], to: 'last' })),
    ).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'mixed-projects' },
    });
    expect(
      await refusalOf(client.frames.order({ frameIds: ['frm_0000000000'], to: 'last' })),
    ).toMatchObject({
      code: 'NOT_FOUND',
    });
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    await agent.frames.order({ frameIds: [b.id], to: 'first' });
    expect((await ids())[0]).toBe(b.id);
  });
});

describe('projects.order', () => {
  it('places projects in the panel, pins and unpins by a drop, and sends project.updated', async () => {
    const { studio, client } = await world.start();
    const add = (slug: string) =>
      client.projects.add({ slug, outputRoot: join(world.base, 'gallery', slug) });
    const a = await add('a');
    const b = await add('b');
    const c = await add('c');
    const slugs = async (): Promise<string[]> => (await client.projects.list()).map((p) => p.slug);
    // a new project is first (the seeded sandbox is the oldest)
    expect(await slugs()).toEqual(['c', 'b', 'a', 'sandbox']);
    const seen = studio.events.bounds()?.newest ?? 0;

    await client.projects.order({ id: a.id, pinned: false, to: 'first' });
    expect(await slugs()).toEqual(['a', 'c', 'b', 'sandbox']);
    const pinned = await client.projects.order({ id: b.id, pinned: true, to: 'first' });
    expect(pinned.pinnedAt).toBeDefined();
    expect(await slugs()).toEqual(['b', 'a', 'c', 'sandbox']);
    await client.projects.order({ id: c.id, pinned: true, before: b.id });
    expect(await slugs()).toEqual(['c', 'b', 'a', 'sandbox']);
    const unpinned = await client.projects.order({ id: c.id, pinned: false, after: a.id });
    expect(unpinned.pinnedAt).toBeUndefined();
    expect(await slugs()).toEqual(['b', 'a', 'c', 'sandbox']);

    // no change, no event
    await client.projects.order({ id: a.id, pinned: false, before: c.id });
    expect(
      studio.events.readAfter(seen).filter((event) => event.type === 'project.updated'),
    ).toHaveLength(4);

    expect(
      await refusalOf(client.projects.order({ id: a.id, pinned: false, before: b.id })),
    ).toMatchObject({ code: 'INVALID_INPUT' });
    expect(
      await refusalOf(client.projects.order({ id: 'prj_0000000000', pinned: false, to: 'last' })),
    ).toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('workspaces.order', () => {
  it('places workspaces in the user’s order, lists them from the highest place, announces workspace.changed and never moves or names the session', async () => {
    const { studio, client } = await world.start();
    const names = async (): Promise<string[]> =>
      (await client.workspaces.list()).map((w) => w.name);
    const work = await client.workspaces.add({ name: 'Work' });
    const home = await client.workspaces.add({ name: 'Home' });
    // a new workspace is last
    expect(await names()).toEqual([SEEDED_MAIN_NAME, 'Work', 'Home']);
    const seen = studio.events.bounds()?.newest ?? 0;

    await client.workspaces.order({ id: home.id, to: 'first' });
    expect(await names()).toEqual(['Home', SEEDED_MAIN_NAME, 'Work']);
    await client.workspaces.order({ id: home.id, after: work.id });
    expect(await names()).toEqual([SEEDED_MAIN_NAME, 'Work', 'Home']);
    await client.workspaces.order({ id: work.id, before: MAIN_WORKSPACE_ID });
    expect(await names()).toEqual(['Work', SEEDED_MAIN_NAME, 'Home']);

    // no change, no event; a new workspace still takes the last place
    await client.workspaces.order({ id: home.id, to: 'last' });
    expect(
      studio.events.readAfter(seen).filter((event) => event.type === 'workspace.changed'),
    ).toHaveLength(3);
    await client.workspaces.add({ name: 'New' });
    expect(await names()).toEqual(['Work', SEEDED_MAIN_NAME, 'Home', 'New']);

    const session = await client.anonymous.start();
    expect(
      await refusalOf(client.workspaces.order({ id: session.workspaceId, to: 'first' })),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(
      await refusalOf(client.workspaces.order({ id: work.id, before: session.workspaceId })),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect(
      await refusalOf(client.workspaces.order({ id: work.id, before: work.id })),
    ).toMatchObject({ code: 'INVALID_INPUT' });
  });
});

describe('projects.contents', () => {
  it('counts a project’s frames, references and saved texts, and refuses an unknown project', async () => {
    const { client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    await generate(client, project, [1, 2]);

    expect(await client.projects.contents({ id: project.id })).toEqual({
      frames: 2,
      refs: 0,
      texts: 0,
    });
    expect(await refusalOf(client.projects.contents({ id: 'prj_0000000000' }))).toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('frames.arrange', () => {
  it('gives a project the time order back and, with the answer, the exact own order, announcing frames.reordered', async () => {
    const { studio, client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const [a, b, c] = await generate(client, project, [1, 2, 3]);
    if (a === undefined || b === undefined || c === undefined) {
      throw new Error('the stub made no frames');
    }
    const ids = async (): Promise<string[]> =>
      (await client.frames.list({ projectId: project.id, status: 'active' })).items.map(
        (item) => item.id,
      );
    await client.frames.order({ frameIds: [a.id], to: 'first' });
    const own = await ids();
    expect(own).toEqual([a.id, c.id, b.id]);
    const seen = studio.events.bounds()?.newest ?? 0;

    const done = await client.frames.arrange({ projectId: project.id, by: 'time' });
    expect(await ids()).toEqual([c.id, b.id, a.id]);
    await client.frames.arrange({ projectId: project.id, order: done.was });
    expect(await ids()).toEqual(own);
    expect(
      studio.events.readAfter(seen).filter((event) => event.type === 'frames.reordered'),
    ).toHaveLength(2);

    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    expect((await agent.frames.arrange({ projectId: project.id, by: 'time' })).was).toHaveLength(3);
  });
});

describe('projects.list folderMissing', () => {
  it('marks a project that holds frames and whose folder is gone, and no other', async () => {
    const { client } = await world.start();
    const lost = await client.projects.add({ slug: 'lost', outputRoot: join(world.base, 'lost') });
    const kept = await client.projects.add({ slug: 'kept', outputRoot: join(world.base, 'kept') });
    await client.projects.add({ slug: 'fresh', outputRoot: join(world.base, 'fresh') });
    await generate(client, lost, [1]);
    await generate(client, kept, [2]);
    await rm(join(world.base, 'lost'), { recursive: true });

    const marks = Object.fromEntries(
      (await client.projects.list()).map((entry) => [entry.slug, entry.folderMissing]),
    );
    expect(marks).toMatchObject({ lost: true, kept: undefined, fresh: undefined });
  });

  it('asks the disk again when a project is opened, and refuses a generate into the folder that went', async () => {
    const { client } = await world.start();
    const lost = await client.projects.add({ slug: 'lost', outputRoot: join(world.base, 'lost') });
    await generate(client, lost, [1]);
    const markOf = async (recheck?: typeof lost.id): Promise<true | undefined> =>
      (await client.projects.list(recheck === undefined ? undefined : { recheck })).find(
        (entry) => entry.slug === 'lost',
      )?.folderMissing;
    // the folder is there and the list keeps that answer
    expect(await markOf()).toBeUndefined();
    await rm(join(world.base, 'lost'), { recursive: true });

    expect(await markOf()).toBeUndefined();
    expect(await markOf(lost.id)).toBe(true);
    expect(await markOf()).toBe(true);
    expect(await refusalOf(generate(client, lost, [2]))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'folder-missing', projectId: lost.id },
    });
  });

  it('refuses a generate into a folder that went with no list asked in between', async () => {
    const { client } = await world.start();
    const lost = await client.projects.add({ slug: 'lost', outputRoot: join(world.base, 'lost') });
    await generate(client, lost, [1]);
    await client.projects.list();
    await rm(join(world.base, 'lost'), { recursive: true });

    expect(await refusalOf(generate(client, lost, [2]))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'folder-missing' },
    });
    // a project with no frame has no folder to lose
    const empty = await client.projects.add({
      slug: 'empty',
      outputRoot: join(world.base, 'empty'),
    });
    await expect(generate(client, empty, [3])).resolves.toHaveLength(1);
  });
});
