/**
 * `frames.crop` on a studio started on port 0 with its own data dir and the stub engine: the child's file on disk at the exact size, its
 * place, the source untouched, its way back through the trash, and the doors: a phone guest and an agent may call it, the session's
 * frames are refused.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER, isGeneratedFrame } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { phoneClient } from './testing/phone-client.ts';
import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

const world = useProjectsWorld();

describe('frames.crop', () => {
  it('makes a child of exactly the rectangle beside the source, announces it, and a trash takes it back', async () => {
    const { studio, client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const [a, b] = await generate(client, project, [1, 2]);
    if (a === undefined || b === undefined) {
      throw new Error('the stub made no frames');
    }
    const sourceBytes = readFileSync(b.files.image.win);
    const seen = studio.events.bounds()?.newest ?? 0;
    const rect = {
      left: 1,
      top: 2,
      width: Math.floor(b.width / 2),
      height: Math.floor(b.height / 2),
    };

    const made = await client.frames.crop({ id: b.id, rect });
    if (made.kind !== 'frame') {
      throw new Error('a rectangle inside the picture is cut at once');
    }
    const child = made.frame;

    expect(child).toMatchObject({
      projectId: project.id,
      mode: 'crop',
      parentId: b.id,
      width: rect.width,
      height: rect.height,
      status: 'active',
    });
    expect(isGeneratedFrame(child) && isGeneratedFrame(b) && child.seed === b.seed).toBe(true);
    expect(child.files.image.win).toBe(b.files.image.win.replace(/\.png$/, '_crop.png'));
    expect(existsSync(child.files.image.win)).toBe(true);
    expect(JSON.parse(readFileSync(child.files.sidecar.win, 'utf8'))).toMatchObject({
      id: child.id,
      parentId: b.id,
      width: rect.width,
    });
    expect(readFileSync(b.files.image.win).equals(sourceBytes)).toBe(true);
    expect(
      (await client.frames.list({ projectId: project.id, status: 'active' })).items.map(
        (item) => item.id,
      ),
    ).toEqual([b.id, child.id, a.id]);
    expect(
      studio.events
        .readAfter(seen)
        .map((event) => event.type)
        .filter((type) => type === 'frame.created' || type === 'frames.reordered'),
    ).toEqual(['frame.created', 'frames.reordered']);

    await client.frames.trash({ ids: [child.id] });
    expect((await client.frames.get({ id: child.id })).status).toBe('trashed');
  });

  it('refuses a rectangle outside the picture and a frame of the anonymous session, writing nothing', async () => {
    const { client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const [a] = await generate(client, project, [1]);
    const live = await client.anonymous.start();
    const session = (await client.projects.list()).find((one) => one.id === live.projectId);
    const [shot] = session === undefined ? [] : await generate(client, session, [5]);
    if (a === undefined || shot === undefined) {
      throw new Error('the stub made no frames');
    }

    expect(
      await refusalOf(
        client.frames.crop({ id: a.id, rect: { left: a.width, top: 0, width: 1, height: 1 } }),
      ),
    ).toMatchObject({ code: 'INVALID_INPUT', data: { reason: 'outside' } });
    expect(
      await refusalOf(
        client.frames.crop({ id: shot.id, rect: { left: 0, top: 0, width: 1, height: 1 } }),
      ),
    ).toMatchObject({ code: 'CONFLICT', data: { reason: 'session', ids: [shot.id] } });

    expect(
      (await client.frames.list({ projectId: project.id, status: 'active' })).items,
    ).toHaveLength(1);
  });

  it('answers a frame of the anonymous session as it always did, whatever the rectangle, before any model is judged', async () => {
    const { studio, client } = await world.start();
    const live = await client.anonymous.start();
    const session = (await client.projects.list()).find((one) => one.id === live.projectId);
    const [shot] = session === undefined ? [] : await generate(client, session, [5]);
    if (shot === undefined) {
      throw new Error('the stub made no frame');
    }
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const plain = { left: 0, top: 0, width: 1, height: 1 };
    const grown = { left: -8, top: 0, width: shot.width + 16, height: shot.height };

    const asked = async (who: typeof client, rect: typeof plain) =>
      refusalOf(who.frames.crop({ id: shot.id, rect, redraw: true, scale: 2 }));

    expect(await asked(client, grown)).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'session' },
    });
    const alike = await asked(agent, plain);
    expect(alike).toMatchObject({ code: 'NOT_FOUND' });
    expect(await asked(agent, grown)).toEqual(alike);
  });

  it('queues one job of the frame’s own model for a rectangle past the picture’s edges, answering its exact size', async () => {
    const { client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const [a] = await generate(client, project, [1]);
    if (a === undefined) {
      throw new Error('the stub made no frame');
    }
    const rect = { left: -8, top: -4, width: a.width + 20, height: a.height + 10 };

    const made = await client.frames.crop({ id: a.id, rect });

    expect(made).toMatchObject({
      kind: 'job',
      size: { width: rect.width, height: rect.height },
    });
    const job = made.kind === 'job' ? await client.jobs.get({ id: made.jobId }) : undefined;
    expect(job).toMatchObject({ model: 'stub', mode: 'patch' });
    expect(
      (await client.frames.list({ projectId: project.id, status: 'active' })).items,
    ).toHaveLength(1);
  });

  it('is open to an agent, stamped with its name, and to a phone guest', async () => {
    const { studio, client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const [a] = await generate(client, project, [1]);
    if (a === undefined) {
      throw new Error('the stub made no frame');
    }
    const tailnet = 'pc.tailnet.ts.net';
    await client.settings.set({ network: { allowedHosts: [tailnet] } });
    const rect = { left: 0, top: 0, width: 1, height: 1 };

    const byAgent = await clientFor(studio.url, { [CLIENT_HEADER]: 'cli' }).frames.crop({
      id: a.id,
      rect,
    });
    const byPhone = await phoneClient(studio.port, tailnet).frames.crop({ id: a.id, rect });

    expect(byAgent.kind === 'frame' ? byAgent.frame.author : byAgent.kind).toMatch(/^agent:/);
    expect(byPhone).toMatchObject({ kind: 'frame', frame: { width: 1, height: 1, mode: 'crop' } });
  });
});
