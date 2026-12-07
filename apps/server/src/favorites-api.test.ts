/**
 * `frames.favorite` and the `favorite` filter of `frames.list`, over a studio on port 0 with its own data
 * dir and the stub engine: «Обране» is a frame's mark apart from its vote, listed across the projects of one workspace, and
 * the anonymous session's frames never reach an agent (the user is the `web` client, the agent `cli`).
 */
import { join } from 'node:path';

import { CLIENT_HEADER } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

const world = useProjectsWorld();

describe('frames.favorite', () => {
  it('marks frames apart from the vote, lists them across a workspace’s projects and keeps the mark through a move', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const first = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const second = await client.projects.add({ slug: 'two', outputRoot: join(world.base, 'two') });
    const work = await client.workspaces.add({ name: 'Робота' });
    const away = await client.projects.add({
      slug: 'away',
      workspaceId: work.id,
      outputRoot: join(world.base, 'away'),
    });
    const [a] = await generate(client, first, [1]);
    const [b] = await generate(client, second, [2]);
    const [c] = await generate(client, away, [3]);
    if (a === undefined || b === undefined || c === undefined) {
      throw new Error('the stub made no frames');
    }

    await client.frames.vote({ ids: [a.id], vote: 'dislike' });
    const done = await client.frames.favorite({ ids: [a.id, b.id, c.id], favorite: true });
    expect(done.items.map((item) => item.favorite)).toEqual([true, true, true]);
    expect(done.items[0]?.vote).toBe('dislike');

    const ids = async (input: Parameters<typeof client.frames.list>[0]) =>
      (await client.frames.list(input)).items.map((item) => item.id).toSorted();
    // each workspace lists its own projects' favourites, whatever the vote
    expect(await ids({ workspaceId: first.workspaceId, favorite: true })).toEqual(
      [a.id, b.id].toSorted(),
    );
    expect(await ids({ workspaceId: work.id, favorite: true })).toEqual([c.id]);
    expect(await ids({ favorite: true })).toEqual([a.id, b.id, c.id].toSorted());
    expect(await ids({ projectId: first.id, favorite: false })).toEqual([]);

    await client.frames.move({ ids: [a.id], projectId: second.id });
    expect((await client.frames.get({ id: a.id })).favorite).toBe(true);
    // an agent sets it too, and an unknown id changes nothing
    expect(
      (await agent.frames.favorite({ ids: [b.id], favorite: false })).items[0]?.favorite,
    ).toBeUndefined();
    expect(
      await refusalOf(agent.frames.favorite({ ids: [a.id, 'frm_0000000000'], favorite: false })),
    ).toMatchObject({ code: 'NOT_FOUND' });
    expect((await client.frames.get({ id: a.id })).favorite).toBe(true);
  });
});
