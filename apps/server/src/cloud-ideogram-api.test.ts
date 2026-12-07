import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';

useCloudWorld();

describe('Ideogram as a connection type', () => {
  it('stands its models in «Модель» once a key the service accepts is saved, priced before the run, the key checked by a quote that draws nothing', async () => {
    const cloud = await startCloud({ key: false });
    const before = (await cloud.client.models.list()).map((model) => model.id);

    await cloud.client.settings.set({ cloud: { keys: { ideogram: cloud.ideogram.key } } });

    const listed = await cloud.client.models.list();
    expect(before.filter((id) => id.startsWith('ideogram-'))).toEqual([]);
    expect(listed.map((model) => model.id)).toEqual(
      expect.arrayContaining(['ideogram-v4-6', 'ideogram-v4-6-edit']),
    );
    expect(listed.find((model) => model.id === 'ideogram-v4-6')?.remote).toMatchObject({
      provider: 'ideogram',
      price: { amount: 0.06, unit: 'image' },
    });
    expect(cloud.ideogram.requests.map((request) => request.query)).toEqual(['?dry_run=true']);
    expect(cloud.ideogram.calls).toEqual([]);
    expect(JSON.stringify(await cloud.client.settings.get())).not.toContain(cloud.ideogram.key);
  });

  it('says «Ключ не підійшов» as a refused key and stores nothing when the service answers its key check 401', async () => {
    const cloud = await startCloud({ key: false, ideogram: { refusal: 401 } });
    const wrong = 'a-key-the-service-refuses';

    const refused = await refusalOf(
      cloud.client.settings.set({ cloud: { keys: { ideogram: wrong } } }),
    );

    expect(refused).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'cloud.keys.ideogram', reason: 'refused' },
    });
    expect((await cloud.client.settings.get()).cloud?.providers).toContainEqual({
      id: 'ideogram',
      keySet: false,
    });
    const file = join(cloud.dataDir, 'config.json');
    expect(existsSync(file) ? readFileSync(file, 'utf8') : '').not.toContain(wrong);
    expect(JSON.stringify(refused)).not.toContain(wrong);
  });

  it('draws a frame of Ideogram 4.6 filed with its provider after one quote and one paid POST, the size and the seed as the endpoint takes them', async () => {
    const cloud = await startCloud({ key: false, ideogramKey: true });

    const { turnId } = await cloud.client.generate.submit({
      ...(await remoteRequest(cloud.client)),
      model: 'ideogram-v4-6',
    });
    await waitFor(async () => {
      const [job] = await cloud.client.jobs.list({ turnId });
      return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state);
    }, 'the job');

    const [job] = await cloud.client.jobs.list({ turnId });
    expect(job?.state).toBe('done');
    const [frame] = (await cloud.client.frames.list({ turnId })).items;
    expect(frame && 'provider' in frame ? frame.provider : undefined).toMatchObject({
      id: 'ideogram',
      type: 'ideogram',
    });
    expect(cloud.ideogram.calls).toMatchObject([
      { path: 'generate/ideogram-4-6', fields: { prompt: 'a yellow coin', seed: '7' } },
    ]);
    const posts = cloud.ideogram.requests.filter((request) => request.method === 'POST');
    expect(posts.map((request) => request.query)).toEqual(['?dry_run=true', '']);
  });
});
