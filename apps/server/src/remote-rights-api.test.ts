import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  PC_ONLY_PROCEDURES,
  RIGHT_OFF_REASON,
  RIGHT_PROCEDURES,
} from '@onart/contracts';
import { ORPCError, safe } from '@orpc/client';
import { describe, expect, it } from 'vitest';

import { clientAs, callOf, restrictedCalls, TAILNET, usePhoneWorld } from './testing/phone-kit.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

const world = usePhoneWorld();
const startStudio = () => world.startStudio();

describe('the rights of other devices', () => {
  const OTHER_THAN_GENERATE = ['models', 'engine', 'settings', 'destroy'] as const;

  /** The contract code a call ended with, or undefined when it did not fail with one (a plain failure of the call itself). */
  const codeOf = async (call: Promise<unknown>): Promise<string | undefined> => {
    const { error } = await safe(call);
    return error instanceof ORPCError ? String(error.code) : undefined;
  };

  /** A studio that another device reaches by `TAILNET`, and that device's calls. */
  const startWithPhone = async () => {
    const started = await startStudio();
    await started.local.settings.set({ network: { allowedHosts: [TAILNET] } });
    return { ...started, calls: restrictedCalls(clientAs(started.port, TAILNET)) };
  };

  it.each(OTHER_THAN_GENERATE)(
    'opens the procedures of «%s» at the next call when he switches it on, and closes them when he switches it off',
    async (right) => {
      const { local, calls } = await startWithPhone();
      const mine = RIGHT_PROCEDURES[right];
      const others = OTHER_THAN_GENERATE.filter((one) => one !== right).flatMap(
        (one) => RIGHT_PROCEDURES[one],
      );
      const refusals = async (names: readonly string[]) =>
        Promise.all(names.map(async (name) => (await refusalOf(callOf(calls, name)())).data));
      const refusedWith = (names: readonly string[]) =>
        names.map((procedure) => ({ procedure, reason: RIGHT_OFF_REASON, right }));

      expect(await refusals(mine)).toMatchObject(refusedWith(mine));

      await local.settings.set({ remote: { rights: { [right]: true } } });
      for (const name of mine) {
        expect(await codeOf(callOf(calls, name)()), name).not.toBe('FORBIDDEN');
      }
      for (const name of others) {
        expect((await refusalOf(callOf(calls, name)())).code, name).toBe('FORBIDDEN');
      }

      await local.settings.set({ remote: { rights: { [right]: false } } });
      expect(await refusals(mine)).toMatchObject(refusedWith(mine));
      // back at its default the setting leaves no trace in the file
      expect(
        JSON.parse(readFileSync(join(world.dataDir, 'config.json'), 'utf8')),
      ).not.toHaveProperty('remote');
    },
  );

  it('lets another device read and generate by default, and holds its changes while «generate» is off', async () => {
    const { local, port } = await startWithPhone();
    const phone = clientAs(port, TAILNET);
    const held = [
      () => phone.queue.pause(),
      () => phone.projects.add({ slug: 'phone-added' }),
      () => phone.jobs.cancel({ id: 'job_0123456789' }),
    ];

    expect((await local.settings.get()).remote?.rights.generate).toBe(true);
    expect(await codeOf(phone.queue.pause())).toBeUndefined();
    await phone.queue.resume();

    await local.settings.set({ remote: { rights: { generate: false } } });
    for (const call of held) {
      const refusal = await refusalOf(call());
      expect(refusal.code).toBe('FORBIDDEN');
      expect(refusal.data).toMatchObject({ reason: RIGHT_OFF_REASON, right: 'generate' });
    }
    // reads stay open, and the PC itself is unaffected
    expect(await phone.queue.status()).toMatchObject({ paused: false });
    expect(await phone.projects.list()).not.toHaveLength(0);
    expect((await phone.settings.get()).remote?.rights.generate).toBe(false);
    await local.queue.pause();
    await local.queue.resume();

    await local.settings.set({ remote: { rights: { generate: true } } });
    expect((await phone.projects.add({ slug: 'phone-added' })).slug).toBe('phone-added');
  });

  it('keeps the network, the password, the rights and the paths on the PC with every right on, and writes nothing of a mixed call', async () => {
    const { local, port, calls } = await startWithPhone();
    const phone = clientAs(port, TAILNET);
    await local.settings.set({
      remote: {
        rights: { generate: true, models: true, engine: true, settings: true, destroy: true },
      },
    });

    // a settings write the right passes
    await phone.settings.set({ history: { depth: 25 } });
    expect((await local.settings.get()).history?.depth).toBe(25);

    for (const input of [
      { network: { allowedHosts: ['evil.example'] } },
      { network: { lan: true } },
      { access: { passwordOn: false } },
      { remote: { rights: { destroy: false } } },
      { paths: { gallery: join(world.dataDir, 'phone-gallery') } },
      { agent: { mcp: { port: 9300 } } },
      { engine: { flags: ['--database-url', 'sqlite:///E:/x.db'] } },
      { history: { depth: 40 }, remote: { rights: { models: false } } },
    ]) {
      const refusal = await refusalOf(phone.settings.set(input));
      expect(refusal.code, JSON.stringify(input)).toBe('FORBIDDEN');
      expect(refusal.data.reason, JSON.stringify(input)).toBeUndefined();
    }
    const kept = await local.settings.get();
    expect(kept.network.allowedHosts).toEqual([TAILNET]);
    expect(kept.history?.depth).toBe(25);
    expect(kept.remote?.rights).toEqual({
      generate: true,
      models: true,
      engine: true,
      settings: true,
      destroy: true,
    });
    expect(kept.pathsInForce.gallery).not.toContain('phone-gallery');

    // and what only this PC does stays refused without a word of rights
    for (const name of PC_ONLY_PROCEDURES) {
      const refusal = await refusalOf(callOf(calls, name)());
      expect(refusal.code, name).toBe('FORBIDDEN');
      expect(refusal.data.reason, name).toBeUndefined();
    }
    expect(world.events).toEqual({ shutdown: 0, opened: [], revealed: [] });
  });

  it('never applies the rights to a request from this PC or to an agent on it', async () => {
    const { local, port, studio } = await startWithPhone();
    await local.settings.set({ remote: { rights: { generate: false } } });
    const agent = clientFor(studio.url, { [CLIENT_HEADER]: 'cli' });

    for (const client of [
      local,
      agent,
      clientAs(port, `127.0.0.1:${String(port)}`),
      clientAs(port, `localhost:${String(port)}`),
    ]) {
      expect(await codeOf(client.queue.pause())).toBeUndefined();
      await client.queue.resume();
      for (const call of [
        () => client.models.cancelDownload(),
        () => client.system.free(),
        () => client.settings.set({ history: { depth: 30 } }),
        () => client.environment.cancel(),
      ]) {
        expect(await codeOf(call())).not.toBe('FORBIDDEN');
      }
    }
  });
});
