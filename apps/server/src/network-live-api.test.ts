import { mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { NETWORK_CHECK_MS } from '@onart/core';
import {
  makeFakeNetworkProbe,
  makeManualTimers,
  makeMemoryNetworkRecords,
} from '@onart/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { hashPassword } from './access-password.ts';
import { listen } from './listen.ts';
import { rawRequest } from './testing/device-http.ts';
import { DEVICE_ADDRESS, healthStatus, PHONE, useNetworkRig, wifi } from './testing/network-kit.ts';
import { refusalOf } from './testing/refusal.ts';
import { clientFor } from './testing/studio-world.ts';

import type { Server } from 'node:net';

const { start, writeConfig, configFile, dataDir } = useNetworkRig();

describe('network.port acts at once, with no restart', () => {
  const held: Server[] = [];
  afterEach(async () => {
    await Promise.all(
      held.splice(0).map(
        (one) =>
          new Promise<void>((resolve) => {
            one.close(() => {
              resolve();
            });
          }),
      ),
    );
  });

  /** A loopback port nothing holds at this moment. */
  const freePort = async (): Promise<number> => {
    const probe = createServer();
    const port = await listen(probe, 0);
    await new Promise<void>((resolve) => {
      probe.close(() => {
        resolve();
      });
    });
    return port;
  };

  it('moves both doors to the new port: served there, refused at the old one, the Host check and the stored port following', async () => {
    writeConfig({ network: { lan: true } });
    const { port, local } = await start({ current: wifi(PHONE) }, { lanHost: DEVICE_ADDRESS });
    const target = await freePort();

    const set = await local.settings.set({ network: { port: target } });

    expect(set.network.port).toBe(target);
    const host = `127.0.0.1:${String(target)}`;
    expect(await healthStatus(target, host)).toBe(200);
    expect(
      (await rawRequest({ port: target, host, address: DEVICE_ADDRESS, path: '/health' })).status,
    ).toBe(200);
    await expect(healthStatus(port, `127.0.0.1:${String(port)}`)).rejects.toMatchObject({
      code: 'ECONNREFUSED',
    });
    // the Host check names the port now held
    expect(await healthStatus(target, `127.0.0.1:${String(port)}`)).toBe(400);
    const moved = clientFor(`http://127.0.0.1:${String(target)}`);
    expect((await moved.settings.get()).networkInForce).toMatchObject({ lan: true, port: target });
    expect(configFile()).toMatchObject({ ports: { server: target } });
  });

  it('refuses a port another program holds, keeps both doors where they were and writes nothing', async () => {
    writeConfig({ network: { lan: true } });
    const { port, local } = await start({ current: wifi(PHONE) }, { lanHost: DEVICE_ADDRESS });
    const holder = createServer();
    held.push(holder);
    const busy = await listen(holder, 0);

    const refusal = await refusalOf(local.settings.set({ network: { port: busy } }));

    expect(refusal).toMatchObject({
      code: 'CONFLICT',
      data: { key: 'network.port', reason: 'busy', port: busy },
    });
    const host = `127.0.0.1:${String(port)}`;
    expect(await healthStatus(port, host)).toBe(200);
    expect(
      (await rawRequest({ port, host, address: DEVICE_ADDRESS, path: '/health' })).status,
    ).toBe(200);
    expect(configFile()).toEqual({ network: { lan: true } });
  });
});

describe('access on a network the studio was not used on', () => {
  const HOME = { name: 'Home', gateway: 'aa-bb-cc-dd-ee-01' };
  const CAFE = { name: 'Cafe', gateway: 'aa-bb-cc-dd-ee-02' };

  /** A studio whose PC sits on `found`, with `known` networks recorded, on the fake probe and hand-moved timers. */
  const guarded = async (found: typeof HOME, known: (typeof HOME)[] = []) => {
    const timers = makeManualTimers();
    const probe = makeFakeNetworkProbe(found);
    const records = makeMemoryNetworkRecords({ known });
    const interfaces = { current: wifi(PHONE) };
    const started = await start(interfaces, {
      lanHost: DEVICE_ADDRESS,
      network: { probe, records, timers },
    });
    return { ...started, probe, records, timers, interfaces };
  };
  const device = (port: number) =>
    rawRequest({
      port,
      host: `127.0.0.1:${String(port)}`,
      address: DEVICE_ADDRESS,
      path: '/health',
    });

  it('closes access with a notice when no password guards it, and turning it on again makes the network known', async () => {
    writeConfig({ network: { lan: true } });
    const { port, local, records } = await guarded(CAFE, [HOME]);

    const state = await local.settings.get();
    expect(state.network.lan).toBe(false);
    expect(state.networkInForce).toMatchObject({
      lan: false,
      notice: { reason: 'unknown-network', network: 'Cafe' },
    });
    expect(configFile()).toMatchObject({ network: { lan: false } });
    await expect(device(port)).rejects.toMatchObject({ code: 'ECONNREFUSED' });

    await local.settings.set({ network: { lan: true } });

    expect((await local.settings.get()).networkInForce).not.toHaveProperty('notice');
    await waitFor(
      async () => (await device(port).catch(() => undefined))?.status === 200,
      'the device to be served again',
    );
    expect(records.current.known).toContainEqual(CAFE);
    expect(records.current.notice).toBeUndefined();
  });

  it('keeps the door shut after a boot read that failed, the setting still on, and opens it once a later read finds the network known', async () => {
    writeConfig({ network: { lan: true } });
    const timers = makeManualTimers();
    const probe = makeFakeNetworkProbe(HOME);
    probe.failing(true);
    const { port, local } = await start(
      { current: wifi(PHONE) },
      {
        lanHost: DEVICE_ADDRESS,
        network: { probe, records: makeMemoryNetworkRecords({ known: [HOME] }), timers },
      },
    );

    expect((await local.settings.get()).network.lan).toBe(true);
    await expect(device(port)).rejects.toMatchObject({ code: 'ECONNREFUSED' });

    probe.failing(false);
    timers.advance(NETWORK_CHECK_MS);

    await waitFor(
      async () => (await device(port).catch(() => undefined))?.status === 200,
      'the device to be served once the network reads known',
    );
    expect((await local.settings.get()).networkInForce).not.toHaveProperty('notice');
  });

  it('keeps access on a new network when a password guards it, and remembers the network', async () => {
    writeConfig({
      network: { lan: true },
      access: { passwordHash: await hashPassword('s3cret-pass') },
    });
    const { local, records } = await guarded(CAFE, [HOME]);

    const state = await local.settings.get();
    expect(state.network.lan).toBe(true);
    expect(state.networkInForce).not.toHaveProperty('notice');
    expect(state.networkInForce.lan).toBe(true);
    expect(records.current.known).toEqual([CAFE, HOME]);
  });

  it('closes access on a new network when the password is stored but its switch is off: nothing guards it', async () => {
    writeConfig({
      network: { lan: true },
      access: { passwordHash: await hashPassword('s3cret-pass'), passwordOn: false },
    });
    const { local } = await guarded(CAFE, [HOME]);

    const state = await local.settings.get();
    expect(state.network.lan).toBe(false);
    expect(state.networkInForce).toMatchObject({ notice: { reason: 'unknown-network' } });
  });

  it('looks again when the PC moves to another network, and closes access on the unknown one', async () => {
    writeConfig({ network: { lan: true } });
    const { port, local, probe, timers, interfaces } = await guarded(HOME, [HOME]);
    expect((await local.settings.get()).network.lan).toBe(true);

    probe.moveTo(CAFE);
    interfaces.current = wifi('10.9.8.7');
    timers.advance(NETWORK_CHECK_MS);

    await waitFor(
      async () => !(await local.settings.get()).network.lan,
      'access to be closed on the new network',
    );
    expect((await local.settings.get()).networkInForce).toMatchObject({
      notice: { network: 'Cafe' },
    });
    await expect(device(port)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
  });

  it('takes access turned on while the network is read, and the settings keep answering', async () => {
    writeConfig({ network: { lan: true } });
    const { local, probe, records, timers, interfaces } = await guarded(HOME, [HOME]);
    let release: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = false;
    probe.identify = async () => {
      asked = true;
      await held;
      return CAFE;
    };
    interfaces.current = wifi('10.9.8.7');
    timers.advance(NETWORK_CHECK_MS);
    await waitFor(() => asked, 'the network to be read');

    await local.settings.set({ network: { lan: false } });
    const turnedOn = local.settings.set({ network: { lan: true } });
    await waitFor(async () => (await local.settings.get()).network.lan, 'access to be on');
    release?.();

    await turnedOn;
    await local.settings.set({ network: { allowedHosts: [] } });
    expect((await local.settings.get()).network.lan).toBe(true);
    expect(records.current.known).toContainEqual(CAFE);
  });

  describe('when the setting cannot be written', () => {
    /** A studio on HOME whose config file then breaks (a folder in its place) and whose PC moves to CAFE. */
    const moved = async () => {
      writeConfig({ network: { lan: true } });
      const world = await guarded(HOME, [HOME]);
      const file = join(dataDir(), 'config.json');
      rmSync(file);
      mkdirSync(file);
      world.probe.moveTo(CAFE);
      world.interfaces.current = wifi('10.9.8.7');
      world.timers.advance(NETWORK_CHECK_MS);
      await waitFor(
        async () => (await world.local.settings.get()).networkInForce.notice !== undefined,
        'the notice to show',
      );
      return {
        ...world,
        mend: () => {
          rmSync(file, { recursive: true });
          writeConfig({ network: { lan: true } });
        },
      };
    };

    it('closes the network door at once, shows the notice, and writes the setting at the next look', async () => {
      const { port, local, timers, mend } = await moved();

      expect((await local.settings.get()).networkInForce).toMatchObject({
        lan: false,
        notice: { network: 'Cafe' },
      });
      await expect(device(port)).rejects.toMatchObject({ code: 'ECONNREFUSED' });

      mend();
      timers.advance(NETWORK_CHECK_MS);
      await waitFor(async () => !(await local.settings.get()).network.lan, 'the setting to follow');
      expect(configFile()).toMatchObject({ network: { lan: false } });
    });

    it('keeps the door shut at the start when the setting cannot be written off', async () => {
      writeConfig({ network: { lan: true } });
      const probe = makeFakeNetworkProbe(CAFE);
      const release = probe.hold();
      const starting = start(
        { current: wifi(PHONE) },
        {
          lanHost: DEVICE_ADDRESS,
          network: {
            probe,
            records: makeMemoryNetworkRecords({ known: [HOME] }),
            timers: makeManualTimers(),
          },
        },
      );
      await waitFor(() => probe.reads() === 1, 'the start to read the network');
      const file = join(dataDir(), 'config.json');
      rmSync(file);
      mkdirSync(file);
      release();
      const { port, local } = await starting;

      expect((await local.settings.get()).networkInForce).toMatchObject({
        lan: false,
        notice: { network: 'Cafe' },
      });
      await expect(device(port)).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    });

    it('opens the door again when the PC is back on a known network before the setting was written', async () => {
      const { port, local, probe, timers, interfaces } = await moved();

      probe.moveTo(HOME);
      interfaces.current = wifi(PHONE);
      timers.advance(NETWORK_CHECK_MS);

      await waitFor(
        async () => (await local.settings.get()).networkInForce.lan,
        'the door to open again',
      );
      expect((await local.settings.get()).networkInForce).not.toHaveProperty('notice');
      expect((await device(port)).status).toBe(200);
    });
  });
});
