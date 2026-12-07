import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { clientWith } from './testing/agent-world.ts';
import { remoteRequest, startCloud, useCloudWorld } from './testing/cloud-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { useWorldKit } from './testing/world/world-kit.ts';

import type { Client } from './testing/studio-world.ts';
import type { TurnId } from '@onart/contracts';

useCloudWorld();
const worlds = useWorldKit();

/** The state of a turn's one job once it ended, or undefined while it runs. */
const endedJob = async (client: Client, turnId: TurnId) => {
  const [job] = await client.jobs.list({ turnId });
  return job !== undefined && ['done', 'failed', 'cancelled'].includes(job.state) ? job : undefined;
};

describe('a frame from fal', () => {
  it(
    'is filed by the scene cloud with the provider, its request id and the seed the fake answered, on a PC with no engine',
    { timeout: 120_000 },
    async () => {
      const { world } = await worlds.start('cloud');
      const listed = await world.client.models.list();
      expect(listed.map((model) => model.id)).toEqual(['fal-flux-1-dev']);
      expect(listed[0]).toMatchObject({ remote: { provider: 'fal' }, default: true });

      const request = await remoteRequest(world.client, 7);
      const { turnId } = await world.client.generate.submit(request);
      await waitFor(async () => (await endedJob(world.client, turnId)) !== undefined, 'the job');

      const { items } = await world.client.frames.list({ turnId });
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ seed: 7, provider: { id: 'fal', requestId: 'req-1' } });
      expect(world.fal.submits).toHaveLength(1);
    },
  );

  it('holds no remote row while no key is stored, and refuses a request naming it with the typed reason', async () => {
    const { studio, client, fal } = await startCloud({ key: false });

    expect((await client.models.list()).map((model) => model.id)).not.toContain('fal-flux-1-dev');
    const refused = await refusalOf(client.generate.submit(await remoteRequest(client)));

    expect(refused).toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      data: { reason: 'provider-key-missing', model: 'fal-flux-1-dev' },
    });
    expect(studio.url).toBeDefined();
    expect(fal.requests).toEqual([]);
  });

  it('says only that the key is stored, and an agent can neither set the section nor spend before the user’s switch', async () => {
    const { studio, client, fal } = await startCloud({ key: false });

    const stored = await client.settings.set({ cloud: { keys: { fal: fal.key } } });

    expect(stored.cloud).toEqual({
      active: 'fal',
      providers: [
        { id: 'fal', keySet: true },
        { id: 'openrouter', keySet: false },
        { id: 'openai', keySet: false },
        { id: 'together', keySet: false },
        { id: 'recraft', keySet: false },
        { id: 'bfl', keySet: false },
        { id: 'gemini', keySet: false },
        { id: 'ideogram', keySet: false },
        { id: 'runware', keySet: false },
        { id: 'replicate', keySet: false },
        { id: 'higgsfield', keySet: false },
      ],
      connections: [],
      agentsMaySpend: false,
      spent: 0,
    });
    expect(JSON.stringify(await client.settings.get())).not.toContain(fal.key);
    const agent = clientWith(studio.url);
    expect((await refusalOf(agent.settings.set({ cloud: { agentsMaySpend: true } }))).code).toBe(
      'FORBIDDEN',
    );
    const asked = await refusalOf(
      agent.generate.submit({ ...(await remoteRequest(agent)), author: 'agent:fern' }),
    );
    expect(asked).toMatchObject({ code: 'FORBIDDEN', data: { reason: 'agent-cannot-spend' } });
    expect(fal.submits).toEqual([]);

    await client.settings.set({ cloud: { agentsMaySpend: true } });
    await expect(
      agent.generate.submit({ ...(await remoteRequest(agent)), author: 'agent:fern' }),
    ).resolves.toHaveProperty('turnId');
  });

  it('lists fal’s models while its key is stored, even with the list of switched-off providers an older file held, and drops that list on the next write', async () => {
    const { client, dataDir } = await startCloud({ legacyOff: true });

    expect((await client.models.list()).map((model) => model.id)).toContain('fal-flux-1-dev');
    expect((await client.settings.get()).cloud?.providers).toEqual([
      { id: 'fal', keySet: true },
      { id: 'openrouter', keySet: false },
      { id: 'openai', keySet: false },
      { id: 'together', keySet: false },
      { id: 'recraft', keySet: false },
      { id: 'bfl', keySet: false },
      { id: 'gemini', keySet: false },
      { id: 'ideogram', keySet: false },
      { id: 'runware', keySet: false },
      { id: 'replicate', keySet: false },
      { id: 'higgsfield', keySet: false },
    ]);
    await client.settings.set({ cloud: { limit: 5 } });
    expect(readFileSync(join(dataDir, 'config.json'), 'utf8')).not.toContain('"off"');
  });

  it('ends a frame that waits when fal’s key is forgotten, with no call to the server', async () => {
    const { client, fal } = await startCloud();
    await client.queue.pause();
    const { turnId } = await client.generate.submit(await remoteRequest(client));

    await client.settings.set({ cloud: { keys: { fal: '' } } });
    await client.queue.resume();
    await waitFor(async () => (await endedJob(client, turnId)) !== undefined, 'the job');

    expect((await endedJob(client, turnId))?.state).not.toBe('done');
    // the price read is the one call the studio may make while the provider is on; the frame's own calls are none
    expect(fal.requests.filter((request) => request.path !== '/v1/models/pricing')).toEqual([]);
  });

  it('refuses an agent that claims to be the user while the user’s switch is off, and stores nothing', async () => {
    const { studio, fal } = await startCloud();
    const agent = clientWith(studio.url);

    const refused = await refusalOf(
      agent.generate.submit({ ...(await remoteRequest(agent)), author: 'user' }),
    );

    expect(refused).toMatchObject({ code: 'FORBIDDEN', data: { reason: 'agent-cannot-spend' } });
    expect(fal.submits).toEqual([]);
  });

  it('is failed `interrupted` by a restart during the call, with its request id kept, and no second submit is sent', async () => {
    const cloud = await startCloud({ fal: { behave: () => ({ kind: 'hold' }) } });
    const { turnId } = await cloud.client.generate.submit(await remoteRequest(cloud.client));
    await cloud.fal.submitted(1);
    await waitFor(
      async () => (await cloud.client.jobs.list({ turnId }))[0]?.progress?.requestId === 'req-1',
      'the request id in the job’s record',
    );

    const again = await cloud.restart();
    const [job] = await again.client.jobs.list({ turnId });

    expect(job).toMatchObject({
      state: 'failed',
      error: {
        code: 'PROVIDER_FAILED',
        details: { provider: 'fal', reason: 'interrupted', requestId: 'req-1' },
      },
    });
    expect(cloud.fal.submits).toHaveLength(1);
    expect(readFileSync(join(cloud.dataDir, 'config.json'), 'utf8')).toContain(cloud.fal.key);
  });
});
