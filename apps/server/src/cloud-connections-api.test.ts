import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { startFakeOpenAiImages } from '@onart/infra/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';

import type { CloudStudio } from './testing/cloud-world.ts';

useCloudWorld();

/** The key the world's fake service accepts, and the models it lists. */
const KEY = 'compatible-secret-key';
const LISTED = Array.from({ length: 42 }, (_, index) => `model-${String(index + 1)}`);

/** The studio's id of a listed model on the first connection. */
const idOf = (model: string): string => `openai-compatible-1-${model}`;

/** A studio over a fake service that lists 42 models behind `KEY`. */
const startListing = (options: { hold?: boolean } = {}): Promise<CloudStudio> =>
  startCloud({
    key: false,
    images: {
      keys: [KEY],
      models: LISTED,
      ...(options.hold === true ? { behave: () => ({ kind: 'hold' as const }) } : {}),
    },
  });

/** Connects the fake with the models picked and answers what `settings.get` then shows of the cloud section. */
const connect = async (cloud: CloudStudio, models: string[] = []) => {
  await cloud.client.settings.set({
    cloud: {
      connect: { type: 'openai-compatible', address: cloud.images.baseUrl, key: KEY, models },
    },
  });
  return (await cloud.client.settings.get()).cloud;
};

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

describe('a connection of the general OpenAI-compatible protocol', () => {
  it('answers the 42 models of the service for a good key, and none (not listed) for a service with no list', async () => {
    const cloud = await startListing();
    const bare = await startFakeOpenAiImages({ keys: [KEY], models: null });

    const typed = await cloud.client.cloud.check({
      type: 'openai-compatible',
      address: `${cloud.images.baseUrl}/`,
      key: KEY,
    });
    const none = await cloud.client.cloud.check({
      type: 'openai-compatible',
      address: bare.baseUrl,
      key: KEY,
    });
    await bare.close();

    expect(typed).toEqual({ listed: true, models: LISTED });
    expect(none).toEqual({ listed: false, models: [] });
  });

  it('stores nothing for a refused key or an unreachable service, and says why without the key', async () => {
    const cloud = await startListing();
    const gone = await startFakeOpenAiImages();
    const deadAddress = gone.baseUrl;
    await gone.close();
    const wrong = 'a-key-the-service-refuses';

    const refused = await refusalOf(
      cloud.client.settings.set({
        cloud: {
          connect: { type: 'openai-compatible', address: cloud.images.baseUrl, key: wrong },
        },
      }),
    );
    const unreachable = await refusalOf(
      cloud.client.settings.set({
        cloud: { connect: { type: 'openai-compatible', address: deadAddress, key: KEY } },
      }),
    );

    expect(refused).toMatchObject({ code: 'PROVIDER_FAILED', data: { reason: 'auth' } });
    expect(unreachable).toMatchObject({
      code: 'PROVIDER_FAILED',
      data: { reason: 'unreachable' },
    });
    expect((await cloud.client.settings.get()).cloud?.connections).toEqual([]);
    const file = join(cloud.dataDir, 'config.json');
    expect(existsSync(file) ? readFileSync(file, 'utf8') : '').not.toContain(wrong);
    expect(JSON.stringify([refused, unreachable])).not.toContain(wrong);
  });

  it('lists the models picked on a connection beside its host, and a frame of one is filed with the connection as its provider', async () => {
    const cloud = await startListing();
    const picked = ['model-3', 'model-7', 'model-40'];

    const section = await connect(cloud, picked);
    const rows = (await cloud.client.models.list()).filter((row) => row.remote !== undefined);
    const { turnId, job } = await drawOne(cloud, idOf('model-7'));
    const frames = (await cloud.client.frames.list({ turnId })).items;

    expect(section?.connections).toEqual([
      {
        id: 'openai-compatible-1',
        type: 'openai-compatible',
        host: new URL(cloud.images.baseUrl).host,
        address: cloud.images.baseUrl,
        models: picked,
      },
    ]);
    expect(rows.map((row) => row.id)).toEqual(picked.map(idOf));
    expect(rows[0]?.remote).toMatchObject({
      provider: 'openai-compatible-1',
      type: 'openai-compatible',
    });
    expect(job?.state).toBe('done');
    expect(frames.map((frame) => ('provider' in frame ? frame.provider : undefined))).toMatchObject(
      [{ id: 'openai-compatible-1', type: 'openai-compatible' }],
    );
    expect(cloud.images.calls).toMatchObject([
      { path: '/images/generations', fields: { model: 'model-7', size: '1024x1024' } },
    ]);
    expect(JSON.stringify([section, await cloud.client.settings.get()])).not.toContain(KEY);
    expect(JSON.stringify(cloud.studio.events.readAfter(0))).not.toContain(KEY);
  });

  it('never gives an id twice: after connection 1 is removed the next is `openai-compatible-2`', async () => {
    const cloud = await startListing();
    await connect(cloud, ['model-1']);

    await cloud.client.settings.set({ cloud: { disconnect: 'openai-compatible-1' } });
    const emptied = (await cloud.client.settings.get()).cloud?.connections;
    const section = await connect(cloud, ['model-1']);

    expect(emptied).toEqual([]);
    expect(section?.connections.map((one) => one.id)).toEqual(['openai-compatible-2']);
  });

  it('keeps every service key and connection when another is added, changed or removed', async () => {
    const cloud = await startListing();
    const stored = () =>
      JSON.parse(readFileSync(join(cloud.dataDir, 'config.json'), 'utf8')) as {
        cloud: { openai?: string; fal?: string; connections?: { id: string; models: string[] }[] };
      };

    await cloud.client.settings.set({ cloud: { keys: { fal: cloud.fal.key } } });
    await connect(cloud, ['model-1']);
    await cloud.client.settings.set({ cloud: { keys: { openai: 'openai-secret-key' } } });
    await cloud.client.settings.set({
      cloud: { connectionModels: { id: 'openai-compatible-1', models: ['model-2', 'model-3'] } },
    });
    const second = await connect(cloud, ['model-4']);
    await cloud.client.settings.set({ cloud: { keys: { openai: '' } } });
    await cloud.client.settings.set({ cloud: { disconnect: 'openai-compatible-2' } });

    expect(second?.connections.map((one) => one.id)).toEqual([
      'openai-compatible-1',
      'openai-compatible-2',
    ]);
    expect(stored().cloud).toMatchObject({
      fal: cloud.fal.key,
      connections: [{ id: 'openai-compatible-1', models: ['model-2', 'model-3'] }],
    });
    expect(stored().cloud.openai).toBeUndefined();
  });

  it('starts over a hand-edited address that is no address, lists the connection by it and lets it be removed', async () => {
    const cloud = await startListing();
    await connect(cloud, ['model-1']);
    const file = join(cloud.dataDir, 'config.json');
    const stored = JSON.parse(readFileSync(file, 'utf8')) as {
      cloud: { connections: { address: string }[] };
    };
    stored.cloud.connections[0] = { ...stored.cloud.connections[0], address: 'not an address' };
    writeFileSync(file, JSON.stringify(stored));

    const again = await cloud.restart();
    const shown = (await again.client.settings.get()).cloud?.connections;
    const rows = (await again.client.models.list()).filter((row) => row.remote !== undefined);
    await again.client.settings.set({ cloud: { disconnect: 'openai-compatible-1' } });

    expect(shown).toMatchObject([
      { id: 'openai-compatible-1', host: 'not an address', address: 'not an address' },
    ]);
    expect(rows.map((row) => row.id)).toEqual([idOf('model-1')]);
    expect((await again.client.settings.get()).cloud?.connections).toEqual([]);
  });

  it('refuses a check the service redirects as `redirected`, naming the other host, sending nothing there and storing nothing', async () => {
    const elsewhere = await startFakeOpenAiImages({ keys: [KEY], models: LISTED });
    const cloud = await startCloud({
      key: false,
      images: {
        keys: [KEY],
        modelsRedirect: { kind: 'redirect', status: 302, location: `${elsewhere.baseUrl}/models` },
      },
    });

    const checked = await refusalOf(
      cloud.client.cloud.check({
        type: 'openai-compatible',
        address: cloud.images.baseUrl,
        key: KEY,
      }),
    );
    const connected = await refusalOf(
      cloud.client.settings.set({
        cloud: { connect: { type: 'openai-compatible', address: cloud.images.baseUrl, key: KEY } },
      }),
    );
    await elsewhere.close();

    const redirected = {
      code: 'PROVIDER_FAILED',
      data: { reason: 'redirected', to: new URL(elsewhere.baseUrl).host },
    };
    expect(checked).toMatchObject(redirected);
    expect(connected).toMatchObject(redirected);
    expect(elsewhere.requests).toEqual([]);
    expect((await cloud.client.settings.get()).cloud?.connections).toEqual([]);
  });

  it.each([307, 308])(
    'ends a frame whose paid POST the service answers %i as `redirected`, with one POST and nothing sent on',
    async (status) => {
      const elsewhere = await startFakeOpenAiImages({ keys: [KEY] });
      const cloud = await startCloud({
        key: false,
        images: {
          keys: [KEY],
          models: LISTED,
          behave: () => ({
            kind: 'redirect',
            status,
            location: `${elsewhere.baseUrl}/images/generations`,
          }),
        },
      });
      await connect(cloud, ['model-1']);

      const { job } = await drawOne(cloud, idOf('model-1'));
      await elsewhere.close();

      expect(job).toMatchObject({
        state: 'failed',
        error: {
          code: 'PROVIDER_FAILED',
          details: { reason: 'redirected', to: new URL(elsewhere.baseUrl).host },
        },
      });
      expect(cloud.images.calls).toHaveLength(1);
      expect(elsewhere.requests).toEqual([]);
    },
  );

  it('lets a job of a removed connection finish and refuses a new one of its model', async () => {
    const cloud = await startListing({ hold: true });
    await connect(cloud, ['model-1']);
    const model = idOf('model-1');
    const { turnId } = await cloud.client.generate.submit({
      ...(await remoteRequest(cloud.client)),
      model,
    });
    await cloud.images.called(1);

    await cloud.client.settings.set({ cloud: { disconnect: 'openai-compatible-1' } });
    cloud.images.release();
    await waitFor(async () => {
      const [job] = await cloud.client.jobs.list({ turnId });
      return job?.state === 'done';
    }, 'the job of the removed connection');
    const refused = await refusalOf(
      cloud.client.generate.submit({ ...(await remoteRequest(cloud.client)), model }),
    );

    expect(refused.code).toBe('NOT_FOUND');
    expect(cloud.images.calls).toHaveLength(1);
    expect((await cloud.client.models.list()).some((row) => row.id === model)).toBe(false);
  });
});
