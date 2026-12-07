import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';

import type { CloudStudio } from './testing/cloud-world.ts';

useCloudWorld();

/** Submits one frame of a Higgsfield model and answers the job once it has ended. */
const drawn = async (cloud: CloudStudio) => {
  const { turnId } = await cloud.client.generate.submit({
    ...(await remoteRequest(cloud.client)),
    model: 'higgsfield-soul',
  });
  await waitFor(async () => {
    const [job] = await cloud.client.jobs.list({ turnId });
    return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state);
  }, 'the job');
  const [job] = await cloud.client.jobs.list({ turnId });
  return { job, turnId };
};

describe('Higgsfield as a connection type', () => {
  it('stands its image models in «Модель» once a key the service accepts is saved, with no list price, and never shows the key back', async () => {
    const cloud = await startCloud({ key: false });
    const before = (await cloud.client.models.list()).map((model) => model.id);

    await cloud.client.settings.set({ cloud: { keys: { higgsfield: cloud.higgsfield.key } } });

    const listed = await cloud.client.models.list();
    expect(before.filter((id) => id.startsWith('higgsfield-'))).toEqual([]);
    expect(listed.map((model) => model.id)).toEqual(
      expect.arrayContaining([
        'higgsfield-soul',
        'higgsfield-soul-v2',
        'higgsfield-qwen-image-3',
        'higgsfield-z-image-turbo',
      ]),
    );
    expect(listed.find((model) => model.id === 'higgsfield-soul')?.remote).toMatchObject({
      provider: 'higgsfield',
    });
    expect(listed.find((model) => model.id === 'higgsfield-soul')?.remote?.price).toBeUndefined();
    expect(cloud.higgsfield.estimates).toHaveLength(1);
    expect(cloud.higgsfield.calls).toEqual([]);
    expect(JSON.stringify(await cloud.client.settings.get())).not.toContain(cloud.higgsfield.key);
  });

  it('says «Ключ не підійшов» as a refused key and stores nothing when the quote answers 401', async () => {
    const cloud = await startCloud({ key: false });
    const wrong = 'an-id:a-secret-the-service-refuses';

    const refused = await refusalOf(
      cloud.client.settings.set({ cloud: { keys: { higgsfield: wrong } } }),
    );

    expect(refused).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'cloud.keys.higgsfield', reason: 'refused' },
    });
    const file = join(cloud.dataDir, 'config.json');
    expect(existsSync(file) ? readFileSync(file, 'utf8') : '').not.toContain(wrong);
    expect(JSON.stringify(refused)).not.toContain(wrong);
  });

  it('asks the quote and then sends one POST for a frame, files it with the quoted price as what was charged, and sends the key in the Authorization header alone', async () => {
    const cloud = await startCloud({ key: false, higgsfieldKey: true });

    const { job, turnId } = await drawn(cloud);

    expect(job?.state).toBe('done');
    expect(
      cloud.higgsfield.requests.filter((one) => one.method === 'POST').map((one) => one.path),
    ).toEqual(['/estimate/higgsfield-ai/soul/standard', '/higgsfield-ai/soul/standard']);
    expect(cloud.higgsfield.calls).toHaveLength(1);
    expect(
      cloud.higgsfield.requests.every((one) =>
        one.keyedHeaders.every((name) => name === 'authorization'),
      ),
    ).toBe(true);
    const [frame] = (await cloud.client.frames.list({ turnId })).items;
    expect(frame && 'provider' in frame ? frame.provider : undefined).toMatchObject({
      id: 'higgsfield',
      type: 'higgsfield',
    });
    expect((await cloud.client.cloud.spend()).entries).toMatchObject([
      { state: 'charged', amount: 0.094 },
    ]);
  });

  it('fails a frame whose quote passes what is left of the monthly limit before any POST is sent, though the model has no list price to judge it by', async () => {
    const cloud = await startCloud({ key: false, higgsfieldKey: true, spendLimit: 0.05 });

    const { job } = await drawn(cloud);

    expect(job?.state).toBe('failed');
    expect(cloud.higgsfield.estimates).toHaveLength(1);
    expect(cloud.higgsfield.calls).toEqual([]);
    expect((await cloud.client.cloud.spend()).entries).toEqual([]);
  });
});
