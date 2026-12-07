import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';

useCloudWorld();

describe('Black Forest Labs as a connection type', () => {
  it('stands its models in «Модель» once a key the service accepts is saved, with the price of FLUX.2 [pro] at 1024 × 1024 before the run', async () => {
    const cloud = await startCloud({ key: false });
    const before = (await cloud.client.models.list()).map((model) => model.id);

    await cloud.client.settings.set({ cloud: { keys: { bfl: cloud.bfl.key } } });

    const listed = await cloud.client.models.list();
    expect(before.filter((id) => id.startsWith('bfl-'))).toEqual([]);
    expect(listed.map((model) => model.id)).toEqual(
      expect.arrayContaining(['bfl-flux-3.1-image', 'bfl-flux-2-pro', 'bfl-flux-kontext-pro']),
    );
    expect(listed.find((model) => model.id === 'bfl-flux-2-pro')?.remote).toMatchObject({
      provider: 'bfl',
      price: { amount: 0.015, unit: 'megapixel', surcharge: 0.015 },
    });
    expect(cloud.bfl.requests.map((request) => request.path)).toEqual(['/v1/credits']);
    expect((await cloud.client.settings.get()).cloud?.providers).toContainEqual({
      id: 'bfl',
      keySet: true,
    });
    expect(JSON.stringify(await cloud.client.settings.get())).not.toContain(cloud.bfl.key);
  });

  it('says «Ключ не підійшов» as a refused key and stores nothing when the service answers its key check 403', async () => {
    const cloud = await startCloud({ key: false, bfl: { refusal: 403 } });
    const wrong = 'a-key-the-service-refuses';

    const refused = await refusalOf(cloud.client.settings.set({ cloud: { keys: { bfl: wrong } } }));

    expect(refused).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'cloud.keys.bfl', reason: 'refused' },
    });
    expect((await cloud.client.settings.get()).cloud?.providers).toContainEqual({
      id: 'bfl',
      keySet: false,
    });
    const file = join(cloud.dataDir, 'config.json');
    expect(existsSync(file) ? readFileSync(file, 'utf8') : '').not.toContain(wrong);
    expect(JSON.stringify(refused)).not.toContain(wrong);
  });

  it('draws a frame of FLUX.2 [pro] filed with its provider, one POST, the size and the seed as the endpoint takes them', async () => {
    const cloud = await startCloud({ key: false, bflKey: true });

    const { turnId } = await cloud.client.generate.submit({
      ...(await remoteRequest(cloud.client)),
      model: 'bfl-flux-2-pro',
    });
    await waitFor(async () => {
      const [job] = await cloud.client.jobs.list({ turnId });
      return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state);
    }, 'the job');

    const [job] = await cloud.client.jobs.list({ turnId });
    expect(job?.state).toBe('done');
    const [frame] = (await cloud.client.frames.list({ turnId })).items;
    expect(frame && 'provider' in frame ? frame.provider : undefined).toMatchObject({
      id: 'bfl',
      type: 'bfl',
    });
    expect(cloud.bfl.calls).toMatchObject([
      {
        path: '/v1/flux-2-pro',
        fields: { prompt: 'a yellow coin', seed: 7, output_format: 'png' },
      },
    ]);
  });
});
