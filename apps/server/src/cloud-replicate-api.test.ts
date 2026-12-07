import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';

useCloudWorld();

describe('Replicate as a connection type', () => {
  it('stands its official models in «Модель» once a token the service accepts is saved, each with its price before the run, and never shows the token back', async () => {
    const cloud = await startCloud({ key: false });
    const before = (await cloud.client.models.list()).map((model) => model.id);

    await cloud.client.settings.set({ cloud: { keys: { replicate: cloud.replicate.key } } });

    const listed = await cloud.client.models.list();
    expect(before.filter((id) => id.startsWith('replicate-'))).toEqual([]);
    expect(listed.map((model) => model.id)).toEqual(
      expect.arrayContaining([
        'replicate-flux-1.1-pro',
        'replicate-flux-schnell',
        'replicate-ideogram-v3-quality',
        'replicate-recraft-v4-pro',
        'replicate-seedream-4.5',
        'replicate-qwen-image',
      ]),
    );
    expect(listed.find((model) => model.id === 'replicate-flux-schnell')?.remote).toMatchObject({
      provider: 'replicate',
      price: { amount: 0.003, unit: 'image' },
    });
    expect(listed.find((model) => model.id === 'replicate-recraft-v4-pro')?.remote).toMatchObject({
      price: { amount: 0.25, unit: 'image' },
    });
    expect(cloud.replicate.checks()).toBe(1);
    expect(cloud.replicate.calls).toEqual([]);
    expect(JSON.stringify(await cloud.client.settings.get())).not.toContain(cloud.replicate.key);
  });

  it('says «Ключ не підійшов» as a refused token and stores nothing when the account check answers 401', async () => {
    const cloud = await startCloud({ key: false });
    const wrong = 'a-token-the-service-refuses';

    const refused = await refusalOf(
      cloud.client.settings.set({ cloud: { keys: { replicate: wrong } } }),
    );

    expect(refused).toMatchObject({
      code: 'INVALID_INPUT',
      data: { key: 'cloud.keys.replicate', reason: 'refused' },
    });
    expect((await cloud.client.settings.get()).cloud?.providers).toContainEqual({
      id: 'replicate',
      keySet: false,
    });
    const file = join(cloud.dataDir, 'config.json');
    expect(existsSync(file) ? readFileSync(file, 'utf8') : '').not.toContain(wrong);
    expect(JSON.stringify(refused)).not.toContain(wrong);
  });

  it('draws a frame filed with the fake’s picture and its provider after one prediction POST, the price recorded as charged', async () => {
    const cloud = await startCloud({ key: false, replicateKey: true });

    const { turnId } = await cloud.client.generate.submit({
      ...(await remoteRequest(cloud.client)),
      model: 'replicate-flux-schnell',
    });
    await waitFor(async () => {
      const [job] = await cloud.client.jobs.list({ turnId });
      return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state);
    }, 'the job');

    const [job] = await cloud.client.jobs.list({ turnId });
    expect(job?.state).toBe('done');
    const [frame] = (await cloud.client.frames.list({ turnId })).items;
    expect(frame && 'provider' in frame ? frame.provider : undefined).toMatchObject({
      id: 'replicate',
      type: 'replicate',
    });
    expect(cloud.replicate.calls).toMatchObject([
      {
        model: 'black-forest-labs/flux-schnell',
        input: { prompt: 'a yellow coin', seed: 7, output_format: 'png' },
        prefer: 'wait=60',
      },
    ]);
    const month = await cloud.client.cloud.spend();
    expect(month.entries).toMatchObject([{ state: 'charged', amount: 0.003 }]);
  });

  it('folds a seed above the model’s schema bound into it, sends it in one POST and keeps the sent seed as the frame’s', async () => {
    const cloud = await startCloud({ key: false, replicateKey: true });

    const { turnId } = await cloud.client.generate.submit({
      ...(await remoteRequest(cloud.client, 3_000_000_000)),
      model: 'replicate-ideogram-v3-quality',
    });
    await waitFor(async () => {
      const [job] = await cloud.client.jobs.list({ turnId });
      return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state);
    }, 'the job');

    const sent = 3_000_000_000 % 2_147_483_648;
    expect(cloud.replicate.calls).toHaveLength(1);
    expect(cloud.replicate.calls[0]?.input.seed).toBe(sent);
    expect(sent).toBeLessThanOrEqual(2_147_483_647);
    const [frame] = (await cloud.client.frames.list({ turnId })).items;
    expect(frame).toMatchObject({ seed: sent });
  });
});
