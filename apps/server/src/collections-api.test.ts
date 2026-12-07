/**
 * `collections.*` and the `collection` filter of `frames.list`, over a studio on port 0 with its own data dir
 * and the stub engine: a collection is a named list of frames per workspace, listed across its projects; its membership ends with
 * the frame's purge and its project's delete. The user is the `web` client, the agent `cli`.
 */
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { CLIENT_HEADER } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

const world = useProjectsWorld();

/** The rows of `collection_frames` the studio left in its database (read once the studio is stopped, so its WAL is in the file). */
const memberRows = (): number => {
  const db = new DatabaseSync(join(world.dataDir, 'studio.db'), { readOnly: true });
  try {
    return Number(db.prepare('SELECT COUNT(*) AS n FROM collection_frames').get()?.n);
  } finally {
    db.close();
  }
};

describe('collections', () => {
  it('keeps a named list of frames across the projects of a workspace, for the user and an agent', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const first = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const second = await client.projects.add({ slug: 'two', outputRoot: join(world.base, 'two') });
    const [a] = await generate(client, first, [1]);
    const [b] = await generate(client, second, [2]);
    if (a === undefined || b === undefined) {
      throw new Error('the stub made no frames');
    }
    const seen = studio.events.bounds()?.newest ?? 0;

    const made = await client.collections.add({ name: 'Cast' });
    expect(made).toMatchObject({ name: 'Cast', workspaceId: first.workspaceId, count: 0 });
    expect(await refusalOf(agent.collections.add({ name: 'cast' }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'name-taken' },
    });

    expect(await client.collections.put({ id: made.id, frameIds: [a.id] })).toMatchObject({
      collection: { count: 1 },
      changed: [a.id],
    });
    // an agent puts frames in too; an unknown id changes nothing
    expect((await agent.collections.put({ id: made.id, frameIds: [b.id] })).changed).toEqual([
      b.id,
    ]);
    expect(
      await refusalOf(agent.collections.put({ id: made.id, frameIds: [a.id, 'frm_0000000000'] })),
    ).toMatchObject({ code: 'NOT_FOUND' });

    const ids = async (collection: typeof made.id) =>
      (await client.frames.list({ collection })).items.map((item) => item.id).toSorted();
    expect(await ids(made.id)).toEqual([a.id, b.id].toSorted());
    expect((await client.collections.list({})).map((one) => one.count)).toEqual([2]);

    // the frame keeps its membership through a move between projects; `take` ends it
    await client.frames.move({ ids: [a.id], projectId: second.id });
    expect(await ids(made.id)).toEqual([a.id, b.id].toSorted());
    expect((await agent.collections.take({ id: made.id, frameIds: [a.id] })).changed).toEqual([
      a.id,
    ]);
    expect(await ids(made.id)).toEqual([b.id]);

    expect((await client.collections.rename({ id: made.id, name: 'Heroes' })).name).toBe('Heroes');
    expect(studio.events.readAfter(seen).some((event) => event.type === 'collection.changed')).toBe(
      true,
    );

    // deleting keeps the user's word for an agent; the frames stay when the user deletes
    expect(await refusalOf(agent.collections.delete({ id: made.id }))).toMatchObject({
      code: 'CONFIRM_NEEDED',
    });
    await client.collections.delete({ id: made.id });
    expect(await client.collections.list({})).toEqual([]);
    expect((await client.frames.get({ id: b.id })).status).toBe('active');
  });

  it('ends a membership with the frame’s purge and with its project’s delete', async () => {
    const { client } = await world.start();
    const kept = await client.projects.add({ slug: 'kept', outputRoot: join(world.base, 'kept') });
    const doomed = await client.projects.add({
      slug: 'doomed',
      outputRoot: join(world.base, 'doomed'),
    });
    const [a] = await generate(client, kept, [1]);
    const [b] = await generate(client, doomed, [2]);
    if (a === undefined || b === undefined) {
      throw new Error('the stub made no frames');
    }
    const made = await client.collections.add({ name: 'Усе' });
    await client.collections.put({ id: made.id, frameIds: [a.id, b.id] });

    // a trashed frame stays a member (its restore brings it back); its purge ends the membership
    await client.frames.trash({ ids: [a.id] });
    expect((await client.collections.list({}))[0]?.count).toBe(1);
    await client.frames.purge({ ids: [a.id] });
    await client.projects.delete({ id: doomed.id, purge: true });
    expect((await client.collections.list({}))[0]?.count).toBe(0);

    await world.stopAll();
    expect(memberRows()).toBe(0);
  });
});
