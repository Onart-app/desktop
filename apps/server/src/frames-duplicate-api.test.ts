/**
 * `frames.duplicate` on a studio started on port 0 with its own data dir and the stub engine: the copy's files on disk, its record,
 * its place in the project's order and the events, read back through the typed client; a phone guest and an agent may call it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CLIENT_HEADER, isGeneratedFrame } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { phoneClient } from './testing/phone-client.ts';
import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { Frame, GeneratedFrame, Project } from '@onart/contracts';

const world = useProjectsWorld();

/** The stub's frames of `seeds` in `project`, as generated frames (a missing or imported one fails the test). */
const made = async (
  client: Parameters<typeof generate>[0],
  project: Project,
  seeds: number[],
): Promise<GeneratedFrame[]> => {
  const frames = await generate(client, project, seeds);
  const generated = frames.filter((frame): frame is GeneratedFrame => isGeneratedFrame(frame));
  if (generated.length !== seeds.length) {
    throw new Error('the stub made no frames');
  }
  return generated;
};

/** The ids of the project's active frames in the order the gallery lists them. */
const standing = async (client: Parameters<typeof generate>[0], project: Project) =>
  (await client.frames.list({ projectId: project.id, status: 'active' })).items.map(
    (item) => item.id,
  );

/** The id of a copy the call answered (a missing one fails the test). */
const idOf = (copy: Frame | undefined): Frame['id'] => {
  if (copy === undefined) {
    throw new Error('no copy was made');
  }
  return copy.id;
};

describe('frames.duplicate', () => {
  it('copies the picture and the sidecar beside the original, as a clean card right after it, and announces it', async () => {
    const { studio, client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const [a, b, c] = await made(client, project, [1, 2, 3]);
    if (a === undefined || b === undefined || c === undefined) {
      throw new Error('the stub made no frames');
    }
    await client.frames.vote({ ids: [b.id], vote: 'like' });
    await client.frames.comment({ id: b.id, comment: 'keep' });
    const seen = studio.events.bounds()?.newest ?? 0;

    const { items } = await client.frames.duplicate({ ids: [b.id] });

    const [copy] = items;
    const copyId = idOf(copy);
    expect(copy).toMatchObject({
      projectId: project.id,
      turnId: b.turnId,
      seed: b.seed,
      status: 'active',
    });
    expect(copyId).not.toBe(b.id);
    expect(copy).not.toHaveProperty('vote');
    expect(copy?.comment ?? null).toBeNull();
    const image = copy?.files.image.win ?? '';
    expect(image).toBe(b.files.image.win.replace(/\.png$/, '_copy.png'));
    expect(existsSync(image)).toBe(true);
    expect(existsSync(b.files.image.win)).toBe(true);
    expect(JSON.parse(readFileSync(copy?.files.sidecar.win ?? '', 'utf8'))).toMatchObject({
      id: copyId,
      seed: b.seed,
      prompt: b.prompt,
    });
    expect(await standing(client, project)).toEqual([c.id, b.id, copyId, a.id]);
    expect(
      studio.events
        .readAfter(seen)
        .map((event) => event.type)
        .filter((type) => type === 'frame.created' || type === 'frames.reordered'),
    ).toEqual(['frame.created', 'frames.reordered']);

    // a copy of a copy never reads _copy_copy, and a repeated id copies once
    const again = await client.frames.duplicate({ ids: [copyId, copyId] });
    expect(again.items.map((item) => item.files.image.win)).toEqual([
      b.files.image.win.replace(/\.png$/, '_copy_v2.png'),
    ]);
  });

  it('copies a batch over two projects, each right after its own original', async () => {
    const { client } = await world.start();
    const one = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const two = await client.projects.add({ slug: 'two', outputRoot: join(world.base, 'two') });
    const [a, b] = await made(client, one, [1, 2]);
    const [x, y] = await made(client, two, [3, 4]);
    if (a === undefined || b === undefined || x === undefined || y === undefined) {
      throw new Error('the stub made no frames');
    }

    const { items } = await client.frames.duplicate({ ids: [x.id, a.id] });

    expect(items.map((item) => item.projectId)).toEqual([two.id, one.id]);
    expect(await standing(client, one)).toEqual([b.id, a.id, idOf(items[1])]);
    expect(await standing(client, two)).toEqual([y.id, x.id, idOf(items[0])]);
  });

  it('refuses a trashed frame, an unknown one and a frame of the anonymous session, copying nothing', async () => {
    const { client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const [a, b] = await made(client, project, [1, 2]);
    if (a === undefined || b === undefined) {
      throw new Error('the stub made no frames');
    }
    await client.frames.trash({ ids: [b.id] });
    const live = await client.anonymous.start();
    const session = (await client.projects.list()).find((one) => one.id === live.projectId);
    const [shot] = session === undefined ? [] : await made(client, session, [5]);
    if (shot === undefined) {
      throw new Error('the stub made no session frame');
    }

    expect(await refusalOf(client.frames.duplicate({ ids: [a.id, b.id] }))).toMatchObject({
      code: 'INVALID_INPUT',
      data: { id: b.id, status: 'trashed' },
    });
    expect(await refusalOf(client.frames.duplicate({ ids: ['frm_0000000000'] }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await refusalOf(client.frames.duplicate({ ids: [shot.id] }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'session', ids: [shot.id] },
    });

    expect(await standing(client, project)).toEqual([a.id]);
  });

  it('is open to an agent and to a phone guest', async () => {
    const { studio, client } = await world.start();
    const project = await client.projects.add({ slug: 'one', outputRoot: join(world.base, 'one') });
    const [a] = await generate(client, project, [1]);
    if (a === undefined) {
      throw new Error('the stub made no frame');
    }
    const tailnet = 'pc.tailnet.ts.net';
    await client.settings.set({ network: { allowedHosts: [tailnet] } });

    const byAgent = await clientFor(studio.url, { [CLIENT_HEADER]: 'cli' }).frames.duplicate({
      ids: [a.id],
    });
    const byPhone = await phoneClient(studio.port, tailnet).frames.duplicate({ ids: [a.id] });

    expect(byAgent.items).toHaveLength(1);
    expect(byPhone.items).toHaveLength(1);
  });
});
