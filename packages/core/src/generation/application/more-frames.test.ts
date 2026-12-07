import { describe, expect, it } from 'vitest';

import { REQUEST, setupGeneration } from '../../testing/generation-world.ts';

import type { MoreFramesInput } from '@onart/contracts';

/** A world whose engine holds the first run until `release`: the turn's first frame runs, the rest wait queued. */
const heldWorld = (options: Parameters<typeof setupGeneration>[0] = {}) => {
  const gate = Promise.withResolvers<undefined>();
  const arrived = Promise.withResolvers<undefined>();
  const world = setupGeneration({
    seeds: [5, 6, 7, 8],
    hold: () => {
      arrived.resolve(undefined);
      return gate.promise;
    },
    ...options,
  });
  return {
    ...world,
    arrived: arrived.promise,
    release: () => {
      gate.resolve(undefined);
    },
  };
};

type World = ReturnType<typeof heldWorld>;

/** What a refused raise must leave alone: the jobs, the turn's ids and the events. */
const footprint = (world: World) => ({
  jobs: world.jobs.records.length,
  turns: JSON.stringify(world.turns.rows),
  events: world.bus.events.length,
});

/** Asks `more` and returns the refusal, after checking the raise stored, appended and published nothing. */
const refusal = async (
  world: World,
  input: MoreFramesInput,
  caller?: Parameters<World['more']>[1],
): Promise<unknown> => {
  const before = footprint(world);
  const error: unknown = await world.more(input, caller).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(footprint(world)).toEqual(before);
  return error;
};

describe('generate.more', () => {
  it('adds the frames a count asks for to the turn, queued, and announces them after the turn', async () => {
    const world = heldWorld();
    const { turnId, jobIds } = await world.submit(REQUEST);
    await world.arrived;

    const more = await world.more({ turnId, count: 2 });

    expect(more.turnId).toBe(turnId);
    expect(more.jobIds).toHaveLength(2);
    const added = world.jobs.records.filter((record) => more.jobIds.includes(record.job.id));
    expect(added.map((record) => record.job.state)).toEqual(['queued', 'queued']);
    expect(added.every((record) => record.job.turnId === turnId)).toBe(true);
    const [turn] = world.turns.rows;
    expect(turn).toMatchObject({ jobIds: [...jobIds, ...more.jobIds] });
    expect(turn).toMatchObject({ request: { seeds: [5, 6] } });
    const types = world.bus.events.map((event) => event.type);
    expect(types.lastIndexOf('turn.updated')).toBeLessThan(types.lastIndexOf('job.updated'));
    world.release();
    await world.settle();
  });

  it('draws no seed the turn holds', async () => {
    const world = heldWorld();
    const { turnId } = await world.submit(REQUEST);
    await world.arrived;

    const { jobIds } = await world.more({ turnId, count: 2 });

    // the scripted source offers 5 and 6 first, the turn's own seeds
    expect(
      world.jobs.records.filter((record) => jobIds.includes(record.job.id)).map((r) => r.job.seed),
    ).toEqual([7, 8]);
    world.release();
    await world.settle();
  });

  it('refuses a count once no frame of the turn is left to run, storing nothing', async () => {
    const world = heldWorld();
    const { turnId } = await world.submit(REQUEST);
    await world.arrived;
    world.release();
    await world.settle();

    expect(await refusal(world, { turnId, count: 1 })).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'turn-ended' },
    });
  });

  it('puts a cancelled seed back on its own turn', async () => {
    const world = heldWorld();
    const { turnId, jobIds } = await world.submit(REQUEST);
    await world.arrived;
    world.executor.cancel(jobIds[1] ?? 'job_0000000000');

    const more = await world.more({ turnId, seeds: [6] });

    const restored = world.jobs.records.find((record) => record.job.id === more.jobIds[0]);
    expect(restored?.job).toMatchObject({ turnId, seed: 6, state: 'queued' });
    world.release();
    await world.settle();
  });

  it('lets one of two close raises of the same seed through, and announces the turn as stored', async () => {
    const world = heldWorld();
    const { turnId, jobIds } = await world.submit(REQUEST);
    await world.arrived;
    world.executor.cancel(jobIds[1] ?? 'job_0000000000');

    const answers = await Promise.allSettled([
      world.more({ turnId, seeds: [6] }),
      world.more({ turnId, count: 1 }),
      world.more({ turnId, seeds: [6] }),
    ]);

    expect(answers.map((answer) => answer.status)).toEqual(['fulfilled', 'fulfilled', 'rejected']);
    const live = world.jobs.records.filter(
      (record) => record.job.turnId === turnId && record.job.state !== 'cancelled',
    );
    expect(live.filter((record) => record.job.seed === 6)).toHaveLength(1);
    const [turn] = world.turns.rows;
    const updates = world.bus.events.filter((event) => event.type === 'turn.updated');
    expect(updates.at(-1)?.data).toEqual(turn);
    world.release();
    await world.settle();
  });

  it('refuses a seed a live or done job of the turn holds', async () => {
    const world = heldWorld();
    const { turnId } = await world.submit(REQUEST);
    await world.arrived;

    // 5 runs, 6 waits
    for (const seed of [5, 6]) {
      expect(await refusal(world, { turnId, seeds: [seed] })).toMatchObject({
        code: 'CONFLICT',
        details: { reason: 'seed-taken', seeds: [seed] },
      });
    }
    world.release();
    await world.settle();
    expect(await refusal(world, { turnId, seeds: [5] })).toMatchObject({
      details: { reason: 'seed-taken' },
    });
  });

  it('refuses frames past the most a request holds', async () => {
    const world = heldWorld();
    const { turnId } = await world.submit({ ...REQUEST, seeds: { from: 0, to: 59 } });
    await world.arrived;

    expect(await refusal(world, { turnId, count: 5 })).toMatchObject({
      code: 'INVALID_INPUT',
      details: { reason: 'range' },
    });
    expect((await world.more({ turnId, count: 4 })).jobIds).toHaveLength(4);
    world.release();
    await world.settle();
  });

  it('refuses a paid model to an agent while the user’s switch is off, as the submit does', async () => {
    const world = heldWorld({ remote: {} });
    const { turnId } = await world.submit({ ...REQUEST, model: 'fake-remote', seeds: [7] });
    await world.settle();

    expect(await refusal(world, { turnId, seeds: [9] }, { agent: true })).toMatchObject({
      code: 'FORBIDDEN',
      details: { reason: 'agent-cannot-spend' },
    });
    expect((await world.more({ turnId, seeds: [9] })).jobIds).toHaveLength(1);
    await world.settle();
  });

  it('refuses a turn that is no generation or does not exist', async () => {
    const world = heldWorld();
    const { turnId } = await world.submit(REQUEST);
    await world.arrived;
    world.turns.rows.push({
      kind: 'note',
      id: 'trn_nnnnnnnnnn',
      projectId: REQUEST.projectId,
      threadId: REQUEST.threadId,
      author: 'user',
      message: 'a note',
      createdAt: '2026-10-16T12:00:00.000Z',
    });

    expect(await refusal(world, { turnId: 'trn_nnnnnnnnnn', count: 1 })).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'not-generate' },
    });
    expect(await refusal(world, { turnId: 'trn_zzzzzzzzzz', count: 1 })).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(turnId).toBeDefined();
    world.release();
    await world.settle();
  });
});
