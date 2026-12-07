import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { openRouterRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';

import type { CloudStudio } from './testing/cloud-world.ts';
import type { Client } from './testing/studio-world.ts';
import type { TurnId } from '@onart/contracts';

useCloudWorld();

/** The studio's ids of the fake's two models the studio lists: one billed per megapixel, one per picture. */
const PER_MEGAPIXEL = 'openrouter-black-forest-labs-flux.2-pro';
const PER_PICTURE = 'openrouter-bytedance-seed-seedream-5-0-pro';

/** Waits until the catalog is read and OpenRouter's models are listed. */
const catalogListed = (client: Client) =>
  waitFor(
    async () =>
      (await client.models.list()).some((model) => model.remote?.provider === 'openrouter'),
    'the models of OpenRouter',
  );

/** The one job of a turn once it ended, or undefined while it runs. */
const endedJob = async (client: Client, turnId: TurnId) => {
  const [job] = await client.jobs.list({ turnId });
  return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state) ? job : undefined;
};

/** Starts a studio with OpenRouter's key stored, submits one frame of `model` and waits for its job to end. */
const drawOne = async (cloud: CloudStudio, model: string) => {
  await catalogListed(cloud.client);
  const { turnId } = await cloud.client.generate.submit(
    await openRouterRequest(cloud.client, model, 7),
  );
  await waitFor(async () => (await endedJob(cloud.client, turnId)) !== undefined, 'the job');
  return { turnId, job: await endedJob(cloud.client, turnId) };
};

describe('the image models of OpenRouter', () => {
  it('lists the per-megapixel and per-picture models of the catalog with their prices, and none that bills per token', async () => {
    const { client } = await startCloud({ openrouterKey: true });
    await catalogListed(client);

    const listed = (await client.models.list()).filter(
      (model) => model.remote?.provider === 'openrouter',
    );
    expect(listed.map((model) => model.id).sort()).toEqual([PER_MEGAPIXEL, PER_PICTURE].sort());
    await waitFor(
      async () =>
        (await client.models.list()).filter(
          (model) => model.remote?.provider === 'openrouter' && model.remote.price !== undefined,
        ).length === 2,
      'both prices',
    );
    const priced = (await client.models.list()).flatMap((model) =>
      model.remote?.provider === 'openrouter' ? [[model.id, model.remote.price]] : [],
    );
    expect(Object.fromEntries(priced)).toEqual({
      [PER_MEGAPIXEL]: { amount: 0.03, unit: 'megapixel', currency: 'USD' },
      [PER_PICTURE]: { amount: 0.003, unit: 'image', currency: 'USD' },
    });
  });

  it('draws a frame on a PC with no engine, sends the controls the model offers, and records the call with its price', async () => {
    const cloud = await startCloud({ openrouterKey: true });
    const { turnId, job } = await drawOne(cloud, PER_MEGAPIXEL);

    expect(job?.state).toBe('done');
    expect(cloud.openrouter.calls).toEqual([
      {
        model: 'black-forest-labs/flux.2-pro',
        prompt: 'a yellow coin',
        n: 1,
        output_format: 'png',
        aspect_ratio: '1:1',
        resolution: '1K',
        seed: 7,
      },
    ]);
    const { items } = await cloud.client.frames.list({ turnId });
    expect(items[0]).toMatchObject({ provider: { id: 'openrouter', requestId: 'gen-1' } });
    const month = await cloud.client.cloud.spend();
    expect(month.entries).toMatchObject([
      {
        provider: 'openrouter',
        endpoint: 'black-forest-labs/flux.2-pro',
        requestId: 'gen-1',
        state: 'charged',
        units: 1,
        unitPrice: 0.03,
        amount: 0.03,
      },
    ]);
  });

  it('ends a frame the provider answers with 402 as `PROVIDER_FAILED` with reason `balance`, with one call and nothing charged', async () => {
    const cloud = await startCloud({
      openrouterKey: true,
      openrouter: { behave: () => ({ kind: 'status', status: 402 }) },
    });
    const { job } = await drawOne(cloud, PER_PICTURE);

    expect(job).toMatchObject({
      state: 'failed',
      error: { code: 'PROVIDER_FAILED', details: { provider: 'openrouter', reason: 'balance' } },
    });
    expect(cloud.openrouter.calls).toHaveLength(1);
    expect((await cloud.client.cloud.spend()).entries).toEqual([]);
  });

  it('keeps the key out of every file of the data folder but the config, out of the events and out of what the studio answers', async () => {
    const cloud = await startCloud({ openrouterKey: true });
    const { turnId } = await drawOne(cloud, PER_PICTURE);
    const key = cloud.openrouter.key;

    const holders = (folder: string): string[] =>
      readdirSync(folder).flatMap((name) => {
        const path = join(folder, name);
        if (statSync(path).isDirectory()) {
          return holders(path);
        }
        return name !== 'config.json' && readFileSync(path).includes(key) ? [path] : [];
      });
    expect(holders(cloud.dataDir)).toEqual([]);
    const answers = JSON.stringify([
      await cloud.client.frames.list({ turnId }),
      await cloud.client.jobs.list({ turnId }),
      await cloud.client.settings.get(),
      await cloud.client.cloud.spend(),
      cloud.studio.events.readAfter(0),
    ]);
    expect(answers).not.toContain(key);
    expect(cloud.openrouter.calls.some((call) => JSON.stringify(call).includes(key))).toBe(false);
    const keyed = cloud.openrouter.requests.filter((request) => request.keyedHeaders.length > 0);
    expect(keyed.length).toBeGreaterThan(0);
    expect(keyed.every((request) => request.keyedHeaders.join() === 'authorization')).toBe(true);
  });
});
