/**
 * `frames.detach` on a studio started on port 0 with its own data dir and the stub engine: a version leaves its card as an image of
 * its own right after the card, the main passes to the base when the main is released, an agent is refused on the user's card, and
 * the events follow; read back through the typed client.
 */
import { CLIENT_HEADER } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { edit, generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor, eventsOf } from './testing/studio-world.ts';

const world = useProjectsWorld();

describe('frames.detach', () => {
  it('takes a version out of its card as a clean image of its own right after the card, then releases the main to its base', async () => {
    const { studio, client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: `${world.base}\\one` });
    const [a, b] = await generate(client, project, [1, 2]);
    if (a === undefined || b === undefined) {
      throw new Error('the stub made no frames');
    }
    await client.frames.vote({ ids: [b.id], vote: 'like' });
    const { version } = await edit(client, project, b, { asVersion: true });
    if (version === undefined) {
      throw new Error('the edit made no frame');
    }
    const standing = async () =>
      (await client.frames.list({ projectId: project.id, status: 'active' })).items.map(
        (item) => item.id,
      );
    expect(await standing()).toEqual([version.id, a.id]);

    const { items } = await client.frames.detach({ id: b.id });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: b.id, files: b.files });
    expect(items[0]?.cardId).not.toBe(b.id);
    expect(items[0]).not.toHaveProperty('vote');
    expect(items[0]).not.toHaveProperty('main');
    expect((await client.frames.versions({ id: version.id })).items.map((one) => one.id)).toEqual([
      version.id,
    ]);
    expect(await standing()).toEqual([version.id, b.id, a.id]);
    expect(eventsOf(studio, 'frames.reordered')).not.toHaveLength(0);
    expect(eventsOf(studio, 'frame.updated').at(-1)?.data).toMatchObject({ ids: [b.id] });

    // a card of one has no row to release
    expect(await refusalOf(client.frames.detach({ id: b.id }))).toMatchObject({
      code: 'INVALID_INPUT',
    });
    // a card of two: releasing its main passes the card to its base
    const { version: second } = await edit(client, project, b, { asVersion: true, seed: 78 });
    const next = await client.frames.detach({ id: second?.id ?? b.id });
    expect(next.items[0]).toMatchObject({ id: second?.id });
    expect(next.items[0]?.cardId).not.toBe(b.id);
    expect(await client.frames.get({ id: b.id })).not.toHaveProperty('main');
    expect(await standing()).toEqual([version.id, b.id, second?.id, a.id]);
  });

  it('refuses an agent on a card that holds a row of the user’s, and leaves it whole', async () => {
    const { client, studio } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: `${world.base}\\one` });
    const [base] = await generate(client, project, [1]);
    if (base === undefined) {
      throw new Error('the stub made no frame');
    }
    await edit(client, project, base, { asVersion: true });
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });

    const refused = await refusalOf(agent.frames.detach({ id: base.id, author: 'agent:fern' }));

    expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'user-card' } });
    expect((await client.frames.versions({ id: base.id })).items).toHaveLength(2);
  });
});
