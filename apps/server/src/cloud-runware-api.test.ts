import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';

useCloudWorld();

describe('Runware as a connection type', () => {
  it('stands its models in «Модель» once a key the service accepts is saved, with the price of a frame at 1024 × 1024 before the run', async () => {
    const cloud = await startCloud({ key: false });

    await cloud.client.settings.set({ cloud: { keys: { runware: cloud.runware.key } } });

    const listed = await cloud.client.models.list();
    expect(listed.map((model) => model.id)).toEqual(
      expect.arrayContaining(['runware-bfl-flux-3-image-klein', 'runware-bfl-flux-2-klein-4b']),
    );
    expect(
      listed.find((model) => model.id === 'runware-bfl-flux-2-klein-4b')?.remote,
    ).toMatchObject({ provider: 'runware', price: { amount: 0.0011, unit: 'image' } });
    expect(cloud.runware.checks()).toBe(1);
    expect(cloud.runware.calls).toEqual([]);
    expect((await cloud.client.settings.get()).cloud?.providers).toContainEqual({
      id: 'runware',
      keySet: true,
    });
    expect(JSON.stringify(await cloud.client.settings.get())).not.toContain(cloud.runware.key);
  });

  it('says «Ключ не підійшов» as a refused key and stores nothing when the service refuses the key', async () => {
    const cloud = await startCloud({ key: false });
    const wrong = 'a-key-the-service-refuses';

    const refused = await refusalOf(
      cloud.client.settings.set({ cloud: { keys: { runware: wrong } } }),
    );

    expect(refused).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'cloud.keys.runware', reason: 'refused' },
    });
    expect((await cloud.client.settings.get()).cloud?.providers).toContainEqual({
      id: 'runware',
      keySet: false,
    });
    const file = join(cloud.dataDir, 'config.json');
    expect(existsSync(file) ? readFileSync(file, 'utf8') : '').not.toContain(wrong);
    expect(JSON.stringify(refused)).not.toContain(wrong);
  });

  it('draws a frame filed with its provider, one task POST, the size and the seed as the model takes them', async () => {
    const cloud = await startCloud({ key: false, runwareKey: true });

    const { turnId } = await cloud.client.generate.submit({
      ...(await remoteRequest(cloud.client)),
      model: 'runware-bfl-flux-2-klein-4b',
    });
    await waitFor(async () => {
      const [job] = await cloud.client.jobs.list({ turnId });
      return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state);
    }, 'the job');

    const [job] = await cloud.client.jobs.list({ turnId });
    expect(job?.state).toBe('done');
    const [frame] = (await cloud.client.frames.list({ turnId })).items;
    expect(frame && 'provider' in frame ? frame.provider : undefined).toMatchObject({
      id: 'runware',
      type: 'runware',
    });
    expect(cloud.runware.calls).toHaveLength(1);
    expect(cloud.runware.calls[0]?.fields).toMatchObject({
      model: 'runware:400@4',
      positivePrompt: 'a yellow coin',
      seed: 7,
    });
  });
});
