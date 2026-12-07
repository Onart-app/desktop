import { describe, expect, it } from 'vitest';

import { REQUEST, setupGeneration } from '../../testing/generation-world.ts';

/** A world whose engine holds every run until `release`, and tells when a run has begun. */
const heldWorld = () => {
  const gate = Promise.withResolvers<undefined>();
  const arrived = Promise.withResolvers<undefined>();
  const world = setupGeneration({
    skip: () => ({ stepsDone: 1, stepsTotal: 4 }),
    hold: () => {
      arrived.resolve(undefined);
      return gate.promise;
    },
  });
  return {
    ...world,
    arrived: arrived.promise,
    release: () => {
      gate.resolve(undefined);
    },
  };
};

describe('jobs.skip', () => {
  it('ends a running job done with its frame noted by the steps done, and a later identical request is not answered from it', async () => {
    const { submit, skip, arrived, release, settle, jobs, frames, engine } = heldWorld();
    const { jobIds } = await submit({ ...REQUEST, seeds: [5] });
    const [id] = jobIds;
    await arrived;

    const answer = await skip({ id: id ?? 'job_0000000000' });
    release();
    await settle();

    expect(answer).toEqual({ stepsDone: 1, stepsTotal: 4 });
    expect(jobs.records[0]?.job.state).toBe('done');
    expect(frames.rows).toHaveLength(1);
    expect(frames.rows[0]).toMatchObject({ stepsDone: 1, stepsTotal: 4 });

    const again = await submit({ ...REQUEST, seeds: [5] });
    await settle();

    expect(again.cached).toEqual([]);
    expect(engine.calls.runs).toHaveLength(2);
  });

  it('refuses a queued job as not running and lets it run whole', async () => {
    const { submit, skip, arrived, release, settle, jobs, frames, engine } = heldWorld();
    const { jobIds } = await submit(REQUEST);
    await arrived;
    const queued = jobIds[1] ?? 'job_0000000000';

    await expect(skip({ id: queued })).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'skip-not-running' },
    });
    release();
    await settle();

    expect(engine.calls.skips).toEqual([]);
    expect(jobs.records.map((record) => record.job.state)).toEqual(['done', 'done']);
    expect(frames.rows.map((frame) => frame.origin === 'generated' && frame.stepsDone)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it('refuses with not sampling when the engine cannot stop a sampler, and keeps the job running', async () => {
    const gate = Promise.withResolvers<undefined>();
    const arrived = Promise.withResolvers<undefined>();
    const { submit, skip, settle, jobs } = setupGeneration({
      hold: () => {
        arrived.resolve(undefined);
        return gate.promise;
      },
    });
    const { jobIds } = await submit({ ...REQUEST, seeds: [5] });
    await arrived.promise;

    await expect(skip({ id: jobIds[0] ?? 'job_0000000000' })).rejects.toMatchObject({
      details: { reason: 'skip-not-sampling' },
    });
    expect(jobs.records[0]?.job.state).toBe('running');
    gate.resolve(undefined);
    await settle();

    expect(jobs.records[0]?.job.state).toBe('done');
  });
});
