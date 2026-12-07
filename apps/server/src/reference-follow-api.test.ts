/**
 * A reference follows the user from project to project over a studio on port 0 with the stub engine: a frame
 * or an asset of another project named as a ref becomes one asset of the project it is generated in, `generate.size` answers for
 * the same draft, and a frame of the anonymous session never crosses into a normal project.
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { SubmitResultSchema, TERMINAL_JOB_STATES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { waitFor } from '@onart/contracts/testing';
import { generate, useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { generateIn } from './testing/session-jobs.ts';
import { makeSampleImage } from '@onart/infra/testing';

import { onSide } from './testing/studio-world.ts';
import type { Client } from './testing/studio-world.ts';
import type { ImageRef, Project } from '@onart/contracts';

const world = useProjectsWorld();

/** A remix in `project` over `refs`, run to its end; answers the refs its turn stored. */
const remix = async (client: Client, project: Project, refs: ImageRef[]) => {
  const thread = await client.threads.ensure({ projectId: project.id, slug: 'edits' });
  const { turnId } = SubmitResultSchema.parse(
    await client.generate.submit({
      projectId: project.id,
      threadId: thread.id,
      model: 'stub',
      mode: 'remix',
      prompt: 'a coin',
      profile: 'sketch',
      aspect: '1:1',
      seeds: [1],
      refs,
    }),
  );
  await waitFor(async () => {
    const jobs = [
      ...(await onSide(client, 'normal').jobs.list({ turnId })),
      ...(await onSide(client, 'session').jobs.list({ turnId })),
    ];
    return jobs.length === 1 && jobs.every((one) => TERMINAL_JOB_STATES.includes(one.state));
  }, 'the job to end');
  const { turns } = await client.threads.get({ id: thread.id });
  const stored = turns.find((turn) => turn.id === turnId);
  return stored?.kind === 'generate' ? (stored.request.refs ?? []) : [];
};

describe('a reference of another project', () => {
  it('is imported once into the project it is generated in, and generate.size answers for it', async () => {
    const { client } = await world.start();
    const home = await client.projects.add({ slug: 'home', outputRoot: join(world.base, 'home') });
    const away = await client.projects.add({ slug: 'away', outputRoot: join(world.base, 'away') });
    const [frame] = await generate(client, home, [1]);
    const photo = await makeSampleImage({ format: 'png', width: 64, height: 48, seed: 4 });
    const asset = await client.assets.upload({
      projectId: home.id,
      file: new File([new Uint8Array(photo)], 'ref.png', { type: 'image/png' }),
    });
    const sources: ImageRef[] = [asset.id, frame?.id ?? asset.id];

    const size = await client.generate.size({
      model: 'stub',
      mode: 'remix',
      projectId: away.id,
      refs: sources,
    });
    // a preview imports nothing
    expect(existsSync(join(away.outputRoot.win, '.onart', 'refs'))).toBe(false);
    const first = await remix(client, away, sources);
    const again = await remix(client, away, sources);

    expect(size.width).toBeGreaterThan(0);
    expect(first.every((ref) => ref.startsWith('ast_') && !sources.includes(ref))).toBe(true);
    expect(first).toHaveLength(2);
    expect(again).toEqual(first);
    // one stored picture per source, however often it is used
    expect(readdirSync(join(away.outputRoot.win, '.onart', 'refs'))).toHaveLength(2);
  });

  it('is refused when it is a frame of the anonymous session and the project a normal one', async () => {
    const { client } = await world.start();
    const real = await client.projects.add({ slug: 'real', outputRoot: join(world.base, 'real') });
    const session = await client.anonymous.start();
    const secret = await generateIn(client, session, 'a coin');
    const frameId = secret?.frameId;
    if (frameId === undefined) {
      throw new Error('the session made no frame');
    }

    const refused = await refusalOf(remix(client, real, [frameId]));

    expect(refused.code).toBe('NOT_FOUND');
    await expect(
      client.generate.size({ model: 'stub', mode: 'remix', projectId: real.id, refs: [frameId] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
