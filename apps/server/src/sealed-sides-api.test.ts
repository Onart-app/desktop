/**
 * The anonymous session and the normal workspaces are two sealed sides of one window over a studio on port 0 with its own
 * data dir and a slow stub: each side reads its own queue and jobs in full and the other's as one opaque row, the other's ids
 * are unknown to it, «Очистити чергу» clears its own side only, the memory shows the other side's use as `other` with a
 * name withheld, the library refuses the session's saves, and no memory status is stored. The user is the `web` client.
 */
import { CLIENT_HEADER, SubmitResultSchema } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { useProjectsWorld } from './testing/projects-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { generateIn } from './testing/session-jobs.ts';
import { clientFor, eventsOf, onSide } from './testing/studio-world.ts';

import type { Client } from './testing/studio-world.ts';
import type { AnonymousSession, Project } from '@onart/contracts';

const world = useProjectsWorld();

/** One step of the stub takes this long: a job stays running for the whole test. */
const SLOW_STEP_MS = 4000;

/** A turn of `seeds` stub jobs in `projectId`, submitted as the user does; answers its turn and job ids. */
const submit = async (client: Client, projectId: Project['id'], seeds: number[]) => {
  const thread = await client.threads.ensure({ projectId, slug: 'main' });
  return SubmitResultSchema.parse(
    await client.generate.submit({
      projectId,
      threadId: thread.id,
      model: 'stub',
      mode: 'pattern',
      prompt: `a coin ${String(seeds[0])}`,
      profile: 'sketch',
      aspect: '1:1',
      seeds,
    }),
  );
};

/** A session whose first job runs, and a normal project whose turn waits behind it. */
const bothSidesAtWork = async (client: Client, dataDir: string) => {
  const real = await client.projects.add({
    slug: 'real',
    outputRoot: `${dataDir}\\projects\\real`,
  });
  const session: AnonymousSession = await client.anonymous.start();
  const inSession = onSide(client, 'session');
  const held = await submit(client, session.projectId, [1, 2]);
  await waitFor(
    async () => (await inSession.queue.status()).running !== null,
    'the session job to run',
  );
  const normal = await submit(client, real.id, [3, 4]);
  await waitFor(async () => (await client.queue.status()).queued === 2, 'the normal jobs to wait');
  return { session, held, normal, inSession };
};

describe('the queue and the jobs of each side', () => {
  it('shows each side its own work in full and the other’s as one row, refuses the other’s ids, and clears only its own side', async () => {
    const { client } = await world.start(SLOW_STEP_MS);
    const { session, held, normal, inSession } = await bothSidesAtWork(client, world.dataDir);
    const onNormal = onSide(client, 'normal');

    // the normal side: its two waiting jobs, the session's run and wait as one row with no id
    const seenNormal = await onNormal.queue.status();
    expect(seenNormal).toMatchObject({ running: null, queued: 2 });
    expect(seenNormal.other).toMatchObject({ running: true, waiting: 1, helper: 0 });
    expect(JSON.stringify(seenNormal)).not.toContain(held.jobIds[0]);
    expect((await onNormal.jobs.list({})).map((job) => job.turnId)).toEqual(
      expect.arrayContaining([normal.turnId]),
    );
    expect(JSON.stringify(await onNormal.jobs.list({}))).not.toContain(held.turnId);
    expect((await onNormal.system.status()).queue.other).toMatchObject({ running: true });

    // the session side: its running job, and the two normal ones as a row
    const seenSession = await inSession.queue.status();
    expect(seenSession).toMatchObject({ running: held.jobIds[0], queued: 1 });
    expect(seenSession.other).toMatchObject({ running: false, waiting: 2 });
    expect(JSON.stringify(await inSession.jobs.list({}))).not.toContain(normal.turnId);

    // the other side's job and turn are unknown
    expect(
      await refusalOf(onNormal.jobs.get({ id: held.jobIds[0] ?? 'job_0000000000' })),
    ).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await refusalOf(onNormal.jobs.cancel({ turnId: held.turnId }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await refusalOf(inSession.jobs.cancel({ turnId: normal.turnId }))).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(
      await refusalOf(onNormal.jobs.skip({ id: held.jobIds[0] ?? 'job_0000000000' })),
    ).toMatchObject({ code: 'NOT_FOUND' });

    // «Очистити» from the normal side cancels its jobs and leaves the session's queued one; pause is the lane's, for both
    const cleared = await onNormal.queue.clear();
    expect(cleared.turns.map((turn) => turn.turnId)).toEqual([normal.turnId]);
    expect((await inSession.queue.status()).queued).toBe(1);
    expect((await onNormal.queue.pause()).paused).toBe(true);
    expect((await inSession.queue.status()).paused).toBe(true);
    expect((await onNormal.queue.resume()).paused).toBe(false);
    expect(session.projectId).toBeDefined();
  });

  it('shows the memory part the other side uses as `other` with its name withheld, and the side that uses it in full', async () => {
    const { client } = await world.start(SLOW_STEP_MS);
    await bothSidesAtWork(client, world.dataDir);

    const usedBy = async (window: Client) =>
      (await window.memory.status({})).parts.filter((part) => part.use !== null);
    const mine = await usedBy(onSide(client, 'session'));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((part) => part.use?.kind === 'job' && part.name !== null)).toBe(true);

    const theirs = await usedBy(onSide(client, 'normal'));
    expect(theirs.map((part) => part.key)).toEqual(mine.map((part) => part.key));
    expect(theirs.every((part) => part.use?.kind === 'other' && part.name === null)).toBe(true);
    expect(JSON.stringify(theirs)).not.toContain('job_');
  });

  it('withholds the model a session job loaded from the normal side and an agent, after the job and after the session', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    const session = await client.anonymous.start();
    await generateIn(client, session, 'a coin');
    const named = (await onSide(client, 'session').memory.status({})).parts.filter(
      (part) => part.role === 'diffusion' && part.state === 'loaded',
    );
    expect(named.map((part) => part.name)).not.toContain(null);
    const unnamed = async (window: Client) =>
      (await window.memory.status({})).parts
        .filter((part) => named.some((one) => one.key === part.key))
        .map((part) => part.name);

    expect(await unnamed(client)).toEqual(named.map(() => null));
    expect(await unnamed(agent)).toEqual(named.map(() => null));
    await client.anonymous.end({ discard: true });
    expect(await unnamed(client)).toEqual(named.map(() => null));
    expect((await agent.system.free()).freed).toEqual([]);
  });

  it('keeps the model the session’s window chose to that side, and forgets it at the session’s end', async () => {
    const { studio, client } = await world.start();
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });
    await client.anonymous.start();
    const inSession = onSide(client, 'session');
    const chosen = (await inSession.memory.status({ models: ['stub'] })).parts
      .filter((part) => part.models.includes('stub'))
      .map((part) => part.key);
    expect(chosen.length).toBeGreaterThan(0);
    // a part the side reads as chosen, or as a part of the chosen model (the stub engine reports its model held all along)
    const listed = async (window: Client) =>
      (await window.memory.status({})).parts.filter(
        (part) => chosen.includes(part.key) && (part.chosen || part.models.includes('stub')),
      );

    expect(await listed(inSession)).not.toEqual([]);
    expect(await listed(client)).toEqual([]);
    expect(await listed(agent)).toEqual([]);

    // the session's list ends with it: a new session's window starts with nothing chosen
    await client.anonymous.end({ discard: true });
    await client.anonymous.start();
    const again = (await onSide(client, 'session').memory.status({})).parts;
    expect(again.filter((part) => chosen.includes(part.key) && part.chosen)).toEqual([]);
  });

  it('stores no memory status in studio.db, whichever side’s job changed the memory', async () => {
    const { studio, client } = await world.start();
    const session = await client.anonymous.start();
    const held = await submit(client, session.projectId, [1]);
    await waitFor(
      async () =>
        (await onSide(client, 'session').jobs.get({ id: held.jobIds[0] ?? 'job_0000000000' }))
          .state === 'done',
      'the session job to end',
    );
    expect(eventsOf(studio, 'memory.changed')).toEqual([]);
  });
});

describe('the library from the session', () => {
  it('refuses a profile and a saved prompt saved from the session side, or scoped to its project, and keeps reading', async () => {
    const { client } = await world.start();
    const session = await client.anonymous.start();
    const inSession = onSide(client, 'session');

    expect(
      await refusalOf(
        inSession.profiles.save({
          model: 'stub',
          name: 'mine',
          values: { steps: 25, cfg: 1, cfgWithNegative: 2.5, longSide: 1024 },
        }),
      ),
    ).toMatchObject({ code: 'CONFLICT', data: { reason: 'anonymous' } });
    expect(
      await refusalOf(
        client.presets.save({ kind: 'prompt', text: 'a fox', projectId: session.projectId }),
      ),
    ).toMatchObject({ code: 'CONFLICT', data: { reason: 'anonymous' } });
    expect(
      await refusalOf(inSession.presets.save({ kind: 'prompt', text: 'a fox' })),
    ).toMatchObject({
      code: 'CONFLICT',
    });
    await inSession.profiles.list({});
    await inSession.presets.list({ kind: 'prompt' });

    // the normal side saves as before
    expect((await client.presets.save({ kind: 'prompt', text: 'a fox' })).duplicate).toBe(false);
  });
});
