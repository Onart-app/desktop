import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';

useCloudWorld();

describe('Google Gemini as a connection type', () => {
  it('stands its models in «Модель» once a key the service accepts is saved, with the price of Nano Banana Pro before the run', async () => {
    const cloud = await startCloud({ key: false });
    const before = (await cloud.client.models.list()).map((model) => model.id);

    await cloud.client.settings.set({ cloud: { keys: { gemini: cloud.gemini.key } } });

    const listed = await cloud.client.models.list();
    expect(before.filter((id) => id.startsWith('gemini-'))).toEqual([]);
    expect(listed.map((model) => model.id)).toEqual(
      expect.arrayContaining(['gemini-gemini-nano-banana-2.1', 'gemini-gemini-3-pro-image']),
    );
    expect(listed.find((model) => model.id === 'gemini-gemini-3-pro-image')?.remote).toMatchObject({
      provider: 'gemini',
      price: { amount: 0.134, unit: 'image' },
    });
    expect(cloud.gemini.requests.map((request) => request.path)).toEqual(['/v1beta/models']);
    expect((await cloud.client.settings.get()).cloud?.providers).toContainEqual({
      id: 'gemini',
      keySet: true,
    });
    expect(JSON.stringify(await cloud.client.settings.get())).not.toContain(cloud.gemini.key);
  });

  it('says «Ключ не підійшов» as a refused key and stores nothing when the service answers its key check 403', async () => {
    const cloud = await startCloud({ key: false, gemini: { refusal: 403 } });
    const wrong = 'a-key-the-service-refuses';

    const refused = await refusalOf(
      cloud.client.settings.set({ cloud: { keys: { gemini: wrong } } }),
    );

    expect(refused).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'cloud.keys.gemini', reason: 'refused' },
    });
    expect((await cloud.client.settings.get()).cloud?.providers).toContainEqual({
      id: 'gemini',
      keySet: false,
    });
    const file = join(cloud.dataDir, 'config.json');
    expect(existsSync(file) ? readFileSync(file, 'utf8') : '').not.toContain(wrong);
    expect(JSON.stringify(refused)).not.toContain(wrong);
  });

  it('draws a frame of Nano Banana 2.1 filed with its provider, one POST, the ratio, tier and seed as the endpoint takes them', async () => {
    const cloud = await startCloud({ key: false, geminiKey: true });

    const { turnId } = await cloud.client.generate.submit({
      ...(await remoteRequest(cloud.client)),
      model: 'gemini-gemini-nano-banana-2.1',
    });
    await waitFor(async () => {
      const [job] = await cloud.client.jobs.list({ turnId });
      return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state);
    }, 'the job');

    const [job] = await cloud.client.jobs.list({ turnId });
    expect(job?.state).toBe('done');
    const [frame] = (await cloud.client.frames.list({ turnId })).items;
    expect(frame && 'provider' in frame ? frame.provider : undefined).toMatchObject({
      id: 'gemini',
      type: 'gemini',
    });
    expect(cloud.gemini.calls).toHaveLength(1);
    expect(cloud.gemini.calls[0]).toMatchObject({
      model: 'gemini-nano-banana-2.1',
      fields: { generationConfig: { responseModalities: ['IMAGE'], seed: 7 } },
    });
  });
});
