import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';

import type { Client } from './testing/studio-world.ts';
import type { TurnId } from '@onart/contracts';

useCloudWorld();

/** The jobs of a turn once all of them ended, else undefined. */
const endedJobs = async (client: Client, turnId: TurnId) => {
  const jobs = await client.jobs.list({ turnId });
  return jobs.length > 0 && jobs.every((job) => ['done', 'failed', 'cancelled'].includes(job.state))
    ? jobs
    : undefined;
};

/** Waits until the fal row carries the price the studio read. */
const priceShown = (client: Client) =>
  waitFor(
    async () => (await client.models.list()).some((model) => model.remote?.price !== undefined),
    'the price on the fal row',
  );

describe('money for the frames of fal', () => {
  it('shows the price on the fal row once the key is stored, and the limit at once, with this month’s sum', async () => {
    const { client } = await startCloud();
    await priceShown(client);

    const [fal] = (await client.models.list()).filter((model) => model.remote !== undefined);
    expect(fal?.remote?.price).toEqual({ amount: 0.025, unit: 'image', currency: 'USD' });
    const set = await client.settings.set({ cloud: { limit: 1.5 } });
    expect(set.cloud).toMatchObject({ limit: 1.5, spent: 0, left: 1.5 });
    expect((await client.settings.get()).cloud).toMatchObject({ limit: 1.5, left: 1.5 });
    const cleared = await client.settings.set({ cloud: { limit: null } });
    expect(cleared.cloud?.limit).toBeUndefined();
  });

  it('ends the second of two queued frames failed `spend-limit` and sends one submit, the first counted in this month’s sum', async () => {
    const { client, fal } = await startCloud();
    await client.settings.set({ cloud: { limit: 0.03 } });
    await client.queue.pause();
    const first = await client.generate.submit(await remoteRequest(client, 7));
    const second = await client.generate.submit(await remoteRequest(client, 8));
    await client.queue.resume();
    await waitFor(
      async () =>
        (await endedJobs(client, first.turnId)) !== undefined &&
        (await endedJobs(client, second.turnId)) !== undefined,
      'both jobs',
    );

    const jobs = [
      ...(await client.jobs.list({ turnId: first.turnId })),
      ...(await client.jobs.list({ turnId: second.turnId })),
    ];
    expect(jobs.map((job) => job.state).sort()).toEqual(['done', 'failed']);
    expect(jobs.flatMap((job) => (job.error === undefined ? [] : [job.error]))).toMatchObject([
      { code: 'CONFLICT', details: { reason: 'spend-limit' } },
    ]);
    expect(fal.submits).toHaveLength(1);
    const month = await client.cloud.spend();
    expect(month.entries).toMatchObject([{ state: 'charged', amount: 0.025 }]);
    expect((await client.settings.get()).cloud).toMatchObject({ spent: 0.025, left: 0.005 });
  });

  it('refuses a request past the limit before it stores anything, and one with no known price while a limit stands', async () => {
    const limited = await startCloud();
    await limited.client.settings.set({ cloud: { limit: 0.01 } });
    const past = await refusalOf(
      limited.client.generate.submit(await remoteRequest(limited.client)),
    );
    expect(past).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'spend-limit', price: 0.025, left: 0.01 },
    });
    expect(limited.fal.submits).toEqual([]);

    const unknown = await startCloud({ fal: { prices: () => 'fail' } });
    await unknown.client.settings.set({ cloud: { limit: 5 } });
    const refused = await refusalOf(
      unknown.client.generate.submit(await remoteRequest(unknown.client)),
    );
    expect(refused).toMatchObject({ code: 'CONFLICT', data: { reason: 'price-unknown' } });
    expect(unknown.fal.submits).toEqual([]);
    expect(await unknown.client.jobs.list({})).toEqual([]);
  });

  it('keeps a call a restart cut off in the record as `maybe`, counted in the month’s sum', async () => {
    const cloud = await startCloud({ fal: { behave: () => ({ kind: 'hold' }) } });
    const { turnId } = await cloud.client.generate.submit(await remoteRequest(cloud.client));
    await cloud.fal.submitted(1);
    await waitFor(
      async () => (await cloud.client.jobs.list({ turnId }))[0]?.progress?.requestId === 'req-1',
      'the request id in the job’s record',
    );

    const again = await cloud.restart();

    const month = await again.client.cloud.spend();
    expect(month.entries).toMatchObject([{ requestId: 'req-1', state: 'maybe', amount: 0.025 }]);
    expect((await again.client.settings.get()).cloud?.spent).toBe(0.025);
  });
});
