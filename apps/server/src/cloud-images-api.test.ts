import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';

import type { CloudStudio } from './testing/cloud-world.ts';

useCloudWorld();

/** The studio's ids of one model of each service on the OpenAI images wire. */
const OPENAI = 'openai-gpt-image-2';
const TOGETHER = 'together-black-forest-labs-flux.1.1-pro';
const RECRAFT = 'recraft-recraftv4-1';

/** Submits one frame of `model` and waits for its job to end. */
const drawOne = async (cloud: CloudStudio, model: string) => {
  const { turnId } = await cloud.client.generate.submit({
    ...(await remoteRequest(cloud.client)),
    model,
  });
  await waitFor(async () => {
    const [job] = await cloud.client.jobs.list({ turnId });
    return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state);
  }, 'the job');
  return { turnId, job: (await cloud.client.jobs.list({ turnId }))[0] };
};

describe('the cloud connection types on the OpenAI images wire', () => {
  it('keeps the keys of fal and OpenRouter beside a key stored for OpenAI, on disk and in what the studio shows', async () => {
    const { client, fal, openrouter, dataDir } = await startCloud({ openrouterKey: true });

    await client.settings.set({ cloud: { keys: { openai: 'openai-secret-key' } } });

    const stored = (
      JSON.parse(readFileSync(join(dataDir, 'config.json'), 'utf8')) as {
        cloud: Record<string, string>;
      }
    ).cloud;
    expect(stored).toMatchObject({
      fal: fal.key,
      openrouter: openrouter.key,
      openai: 'openai-secret-key',
    });
    const shown = await client.settings.get();
    expect(shown.cloud?.providers.filter((one) => one.keySet).map((one) => one.id)).toEqual([
      'fal',
      'openrouter',
      'openai',
    ]);
    expect(JSON.stringify(shown)).not.toContain('openai-secret-key');
  });

  it('draws a frame of OpenAI, Together and Recraft, each filed with its provider and type, one POST each, the size as its service takes it', async () => {
    const cloud = await startCloud({ imagesKeys: ['openai', 'together', 'recraft'] });

    const frames: Awaited<ReturnType<CloudStudio['client']['frames']['list']>>['items'] = [];
    for (const model of [OPENAI, TOGETHER, RECRAFT]) {
      const { turnId, job } = await drawOne(cloud, model);
      expect(job?.state).toBe('done');
      frames.push(...(await cloud.client.frames.list({ turnId })).items);
    }

    expect(frames.map((frame) => ('provider' in frame ? frame.provider : undefined))).toMatchObject(
      [
        { id: 'openai', type: 'openai' },
        { id: 'together', type: 'together' },
        { id: 'recraft', type: 'recraft' },
      ],
    );
    expect(cloud.images.calls).toMatchObject([
      {
        path: '/images/generations',
        fields: { model: 'gpt-image-2', quality: 'medium', size: '1024x1024' },
      },
      {
        path: '/images/generations',
        fields: {
          model: 'black-forest-labs/FLUX.1.1-pro',
          width: 1024,
          height: 1024,
          response_format: 'base64',
        },
      },
      {
        path: '/images/generations',
        fields: { model: 'recraftv4_1', size: '1024x1024', response_format: 'b64_json' },
      },
    ]);
  });

  it('ends a frame the service refuses the key of as `auth`, with one POST and nothing charged, the key never in what the studio answers', async () => {
    const cloud = await startCloud({ imagesKeys: ['openai'] });
    await cloud.client.settings.set({ cloud: { keys: { openai: 'a-key-the-service-refuses' } } });

    const { turnId, job } = await drawOne(cloud, OPENAI);

    expect(job).toMatchObject({
      state: 'failed',
      error: { code: 'PROVIDER_FAILED', details: { provider: 'openai', reason: 'auth' } },
    });
    expect(cloud.images.requests.filter((request) => request.method === 'POST')).toHaveLength(1);
    expect((await cloud.client.cloud.spend()).entries).toEqual([]);
    const answers = JSON.stringify([
      await cloud.client.jobs.list({ turnId }),
      await cloud.client.settings.get(),
      cloud.studio.events.readAfter(0),
    ]);
    expect(answers).not.toContain('a-key-the-service-refuses');
  });
});
