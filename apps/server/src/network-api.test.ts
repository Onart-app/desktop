import { SettingsGetResultSchema, SettingsSetResultSchema } from '@onart/contracts';
import { ORPCError, safe } from '@orpc/client';
import { describe, expect, it, vi } from 'vitest';
import { waitFor } from '@onart/contracts/testing';

import { loadConfig } from './config.ts';
import { createApp } from './create-app.ts';
import { keepLanName } from './lan-control.ts';
import { buildSettings } from './settings.ts';
import { openEventStream, rawRequest } from './testing/device-http.ts';
import { DEVICE_ADDRESS, healthStatus, PHONE, useNetworkRig, wifi } from './testing/network-kit.ts';
import { noGpu } from './testing/no-gpu.ts';
import { clientFor } from './testing/studio-world.ts';

import type { MdnsAnswer, MdnsSocket } from './lan-name.ts';
import type { InterfaceMap } from './network-addresses.ts';
import type { Logger } from 'pino';
import type { EventBus } from '@onart/core';

const rig = useNetworkRig();
const { start, writeConfig, configFile } = rig;

describe("the PC's own addresses in the Host check", () => {
  it('answers by the PC address with the port and no other, takes a new address at once with no settings call, and drops the one the PC lost', async () => {
    const interfaces = { current: wifi(PHONE) };
    const { port } = await start(interfaces);
    const roamed = '192.168.77.9';

    expect(await healthStatus(port, `${PHONE}:${String(port)}`)).toBe(200);
    expect(await healthStatus(port, `192.168.77.6:${String(port)}`)).toBe(400);
    expect(await healthStatus(port, `${PHONE}:${String(port + 1)}`)).toBe(400);
    expect(await healthStatus(port, PHONE)).toBe(400);
    expect(await healthStatus(port, `127.0.0.1:${String(port)}`)).toBe(200);

    interfaces.current = wifi(roamed);
    expect(await healthStatus(port, `${roamed}:${String(port)}`)).toBe(200);
    expect(await healthStatus(port, `${PHONE}:${String(port)}`)).toBe(400);
    // an address the PC never had stays refused after the re-read
    expect(await healthStatus(port, `192.168.77.200:${String(port)}`)).toBe(400);
  });
});

describe('settings.set network.lan and network.port', () => {
  it('stores them and, on a studio pinned to its port, leaves the listener and the other keys alone', async () => {
    const { port, local } = await start({ current: wifi(PHONE) });
    // a process pinned to loopback names its port and the address other devices would open; access is off until the user turns it on
    const pinned = SettingsGetResultSchema.parse(await local.settings.get());
    expect(pinned.network).toMatchObject({ lan: false, port: 9240 });
    expect(pinned.networkInForce).toEqual({
      lan: false,
      port,
      phoneUrls: [`http://${PHONE}:${String(port)}`],
      pinned: true,
    });
    await local.settings.set({ network: { allowedHosts: ['pc.ts.net'] } });

    const set = SettingsSetResultSchema.parse(
      await local.settings.set({ network: { lan: true, port: 9341 } }),
    );
    expect(set.network).toEqual({ allowedHosts: ['pc.ts.net'], lan: true, port: 9341 });
    expect(configFile()).toMatchObject({
      allowedHosts: ['pc.ts.net'],
      network: { lan: true },
      ports: { server: 9341 },
    });

    // the pinned process still listens where it started; the next start reads the file
    const got = await local.settings.get();
    expect(got.network).toMatchObject({ lan: true, port: 9341 });
    expect(got.networkInForce).toMatchObject({ lan: false, port });
    expect(await healthStatus(port, `127.0.0.1:${String(port)}`)).toBe(200);

    const next = await loadConfig({ dataDir: rig.dataDir() });
    expect(next).toMatchObject({ listenPort: 9341, lanInForce: true });
  });

  it('refuses the engine port as the studio port and writes nothing', async () => {
    const { local } = await start({ current: wifi(PHONE) });

    const failed = await safe(local.settings.set({ network: { port: 9241 } }));
    expect(failed.error).toBeInstanceOf(ORPCError);
    expect(configFile).toThrow();
    expect((await local.settings.get()).network.port).toBe(9240);
  });
});

describe('network.lan acts at once, with no restart', () => {
  it('opens the network listener on the switch and, off, refuses the device and ends its open stream, the PC served throughout', async () => {
    writeConfig({ network: { lan: true } });
    const { port, local } = await start({ current: wifi(PHONE) }, { lanHost: DEVICE_ADDRESS });
    const host = `127.0.0.1:${String(port)}`;
    const device = () => rawRequest({ port, host, address: DEVICE_ADDRESS, path: '/health' });
    const pc = () => healthStatus(port, host);
    const lanInForce = async () => (await local.settings.get()).networkInForce.lan;

    // on at start: the device is served, so is the PC
    expect((await device()).status).toBe(200);
    expect(await pc()).toBe(200);
    expect(await lanInForce()).toBe(true);
    const stream = openEventStream({ port, host, address: DEVICE_ADDRESS });
    await waitFor(() => stream.bytes() > 0, 'the device stream to open');

    // off: live, the device's stream ends and no new connection of it is accepted
    await local.settings.set({ network: { lan: false } });
    await waitFor(() => stream.ended(), 'the device stream to end');
    await expect(device()).rejects.toMatchObject({ code: 'ECONNREFUSED' });
    expect(await pc()).toBe(200);
    await waitFor(async () => !(await lanInForce()), 'the LAN to go off');

    // on again: the device is served with no restart
    await local.settings.set({ network: { lan: true } });
    // the listener opens after the answer (lan-control follows the event): until then a device's connection is refused
    await waitFor(
      async () => (await device().catch(() => undefined))?.status === 200,
      'the device to be served again',
    );
    expect(await pc()).toBe(200);
    expect(await lanInForce()).toBe(true);
  });
});

// The listener is never bound here: a studio that is not pinned to loopback is built as settings only.
describe('a studio with access off announces no name', () => {
  it('never opens the mDNS socket on a loopback-pinned studio', async () => {
    const mdns = vi.fn();
    const app = createApp(await loadConfig({ dataDir: rig.dataDir(), port: 0 }), {
      gpu: noGpu,
      mdns,
    });
    rig.track(app);
    const studio = await app.start();
    const settings = await clientFor(studio.url).settings.get({});
    expect(mdns).not.toHaveBeenCalled();
    expect(settings.networkInForce).not.toHaveProperty('nameUrl');
  });
});

describe('the mDNS name reaches the clients when it is claimed or lost after the start', () => {
  /** A socket on which the named device already answers `onart.local`; `hear` plays a later response. */
  const socketWith = () => {
    const responders = new Set<(answers: readonly MdnsAnswer[]) => void>();
    const socket: MdnsSocket = {
      onQuery: () => undefined,
      onResponse: (handler) => {
        responders.add(handler);
        return () => {
          responders.delete(handler);
        };
      },
      query: () => undefined,
      respond: () => Promise.resolve(),
      destroy: () => Promise.resolve(),
    };
    const hear = (answers: readonly MdnsAnswer[]) => {
      for (const handler of [...responders]) {
        handler(answers);
      }
    };
    return { socket, hear };
  };
  const log = {
    warn: vi.fn(),
    info: vi.fn(),
    child: () => log,
  } as unknown as Logger;

  it('tells the clients once the name is taken, and again when a clash takes it away', async () => {
    const { socket, hear } = socketWith();
    const changed = vi.fn();
    const names = keepLanName({ mdns: () => socket });
    names.begin(true, { refreshAddresses: () => ['192.168.1.20'], announce: changed }, log);
    // the real probe waits 750 ms for a rival
    await waitFor(() => changed.mock.calls.length === 1, 'the first announcement');
    expect(names.current()).toBe('onart.local');

    hear([{ name: 'onart.local', type: 'A', ttl: 120, data: '192.168.1.99' }]);
    await waitFor(() => changed.mock.calls.length === 2, 'the second announcement');
    expect(names.current()).toBe('onart-2.local');
    await names.stop();
  });

  it('announces the settings again as settings.changed, so networkInForce.nameUrl is fetched anew', async () => {
    const publish = vi.fn();
    writeConfig({ network: { lan: true } });
    const config = await loadConfig({ dataDir: rig.dataDir() });
    const held = { current: null as string | null };
    const settings = buildSettings(config, { publish } as unknown as EventBus, {
      layout: (await import('./runtime-layout.ts')).runtimeLayout(),
      listeningPort: () => 9240,
      interfaces: () => wifi(PHONE),
      lanName: () => held.current,
    });
    expect(settings.networkInForce()).not.toHaveProperty('nameUrl');

    held.current = 'onart.local';
    settings.announce();

    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledWith({ type: 'settings.changed', data: settings.get() });
    expect(settings.networkInForce().nameUrl).toBe('http://onart.local:9240');
  });
});

describe('the phone addresses of a studio that listens on the home network', () => {
  const bus = { publish: vi.fn() } as unknown as EventBus;

  const lanSettings = async (interfaces: { current: InterfaceMap }) => {
    writeConfig({ network: { lan: true } });
    const config = await loadConfig({ dataDir: rig.dataDir() });
    expect(config.lanInForce).toBe(true);
    return buildSettings(config, bus, {
      layout: (await import('./runtime-layout.ts')).runtimeLayout(),
      listeningPort: () => 9240,
      interfaces: () => interfaces.current,
    });
  };

  it('opens http://<ip>:<port> for each address of the PC, the Wi-Fi first', async () => {
    const interfaces = { current: wifi('10.0.0.4', PHONE) };
    const settings = await lanSettings(interfaces);

    expect(settings.networkInForce()).toEqual({
      lan: true,
      port: 9240,
      phoneUrls: [`http://${PHONE}:9240`, 'http://10.0.0.4:9240'],
      pinned: false,
    });
    expect(settings.ownAddresses()).toEqual([PHONE, '10.0.0.4']);
  });

  it('names the mDNS name beside the addresses while one is held, and not otherwise', async () => {
    writeConfig({ network: { lan: true } });
    const config = await loadConfig({ dataDir: rig.dataDir() });
    const held = { current: 'onart-2.local' as string | null };
    const settings = buildSettings(config, bus, {
      layout: (await import('./runtime-layout.ts')).runtimeLayout(),
      listeningPort: () => 9240,
      interfaces: () => wifi(PHONE),
      lanName: () => held.current,
    });
    expect(settings.networkInForce().nameUrl).toBe('http://onart-2.local:9240');
    held.current = null;
    expect(settings.networkInForce()).not.toHaveProperty('nameUrl');
  });

  it('enumerates again on every read and after a change, so a new Wi-Fi address shows', async () => {
    const interfaces = { current: wifi(PHONE) };
    const settings = await lanSettings(interfaces);

    interfaces.current = wifi('192.168.77.9');
    expect(settings.ownAddresses()).toEqual([PHONE]);
    expect(settings.networkInForce().phoneUrls).toEqual(['http://192.168.77.9:9240']);
    expect(settings.ownAddresses()).toEqual(['192.168.77.9']);

    interfaces.current = wifi('192.168.77.12');
    await settings.set({ network: { allowedHosts: [] } });
    expect(settings.ownAddresses()).toEqual(['192.168.77.12']);
  });

  it('keeps the port of the listener, not the configured one, in the addresses', async () => {
    const settings = await lanSettings({ current: wifi(PHONE) });
    await settings.set({ network: { port: 9399 } });

    expect(settings.get().network.port).toBe(9399);
    expect(settings.networkInForce().phoneUrls).toEqual([`http://${PHONE}:9240`]);
  });

  it('has no address when the PC has no network', async () => {
    const settings = await lanSettings({ current: {} });
    expect(settings.networkInForce()).toEqual({
      lan: true,
      port: 9240,
      phoneUrls: [],
      pinned: false,
    });
  });
});
