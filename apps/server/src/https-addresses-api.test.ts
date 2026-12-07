import { X509Certificate } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { connect as netConnect, createServer } from 'node:net';
import { join } from 'node:path';
import { connect } from 'node:tls';

import { waitFor } from '@onart/contracts/testing';
import { NETWORK_CHECK_MS } from '@onart/core';
import {
  makeFakeNetworkProbe,
  makeManualTimers,
  makeMemoryNetworkRecords,
} from '@onart/core/testing';
import { afterEach, describe, expect, it } from 'vitest';

import { listen } from './listen.ts';
import { rawRequest } from './testing/device-http.ts';
import { DEVICE_ADDRESS, useNetworkRig, wifi } from './testing/network-kit.ts';

import type { Server } from 'node:net';

const rig = useNetworkRig();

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

/** A port on `DEVICE_ADDRESS` nothing holds at this moment. */
const freePort = async (): Promise<number> => {
  const probe = createServer();
  const port = await listen(probe, 0, DEVICE_ADDRESS);
  await new Promise<void>((resolve) => {
    probe.close(() => {
      resolve();
    });
  });
  return port;
};

/** What a TCP connect to `host:port` ends with: `connected` or the error's code. */
const connectCode = (host: string, port: number): Promise<string> =>
  new Promise((resolve) => {
    const socket = netConnect({ host, port }, () => {
      socket.destroy();
      resolve('connected');
    });
    socket.on('error', (error: NodeJS.ErrnoException) => {
      resolve(error.code ?? error.message);
    });
  });

describe('the addresses other devices are given', () => {
  it('are https on the https door while it is open or can open, with the root offered once', async () => {
    const httpsPort = await freePort();
    const { port, local } = await rig.start(
      { current: wifi(DEVICE_ADDRESS) },
      { lanHost: DEVICE_ADDRESS, httpsPort },
    );

    // access off: shown as they will answer
    const off = (await local.settings.get()).networkInForce;
    expect(off.lan).toBe(false);
    expect(off.phoneUrls).toEqual([`https://${DEVICE_ADDRESS}:${String(httpsPort)}`]);
    expect(off).not.toHaveProperty('rootFingerprint');

    await local.settings.set({ network: { lan: true } });
    await waitFor(async () => (await local.https.status()).on, 'the https door to open');
    const on = (await local.settings.get()).networkInForce;
    expect(on.phoneUrls).toEqual([`https://${DEVICE_ADDRESS}:${String(httpsPort)}`]);
    expect(on.rootFingerprint).toBe((await local.https.status()).root?.fingerprint);
    expect(on).not.toHaveProperty('httpsProblem');
    expect(on.port).toBe(port);
  });

  it('stay https and unserved, with why, while 9244 is held by another process', async () => {
    const httpsPort = await freePort();
    const holder = createServer();
    held.push(holder);
    await listen(holder, httpsPort, DEVICE_ADDRESS);
    rig.writeConfig({ network: { lan: true } });
    const { port, local } = await rig.start(
      { current: wifi(DEVICE_ADDRESS) },
      { lanHost: DEVICE_ADDRESS, httpsPort },
    );

    expect(await local.https.status()).toMatchObject({
      on: false,
      problem: { reason: 'busy', port: httpsPort },
    });
    const inForce = (await local.settings.get()).networkInForce;
    expect(inForce).toMatchObject({
      lan: false,
      httpsProblem: { reason: 'busy', port: httpsPort },
      phoneUrls: [`https://${DEVICE_ADDRESS}:${String(httpsPort)}`],
    });
    // no http stands in for it
    expect(await connectCode(DEVICE_ADDRESS, port)).toBe('ECONNREFUSED');
  });

  it('stay https and unserved, with why, while the certificate cannot be made', async () => {
    // a file where the folder of the certificates should be
    writeFileSync(join(rig.dataDir(), 'tls'), 'not a folder');
    rig.writeConfig({ network: { lan: true } });
    const { port, local } = await rig.start(
      { current: wifi(DEVICE_ADDRESS) },
      { lanHost: DEVICE_ADDRESS, httpsPort: await freePort() },
    );

    expect((await local.https.status()).problem).toEqual({ reason: 'failed' });
    expect((await local.settings.get()).networkInForce.lan).toBe(false);
    expect(await connectCode(DEVICE_ADDRESS, port)).toBe('ECONNREFUSED');
  });
});

describe('the plain http listener', () => {
  it('answers this PC on loopback and no network address while access is on', async () => {
    rig.writeConfig({ network: { lan: true } });
    const { port, local } = await rig.start(
      { current: wifi(DEVICE_ADDRESS) },
      { lanHost: DEVICE_ADDRESS, httpsPort: await freePort() },
    );
    await waitFor(async () => (await local.https.status()).on, 'the https door to open');

    expect(await connectCode(DEVICE_ADDRESS, port)).toBe('ECONNREFUSED');
    const pc = await rawRequest({ port, host: `127.0.0.1:${String(port)}`, path: '/health' });
    expect(pc.status).toBe(200);
  });
});

describe('an address change while access is on', () => {
  it('is named by the leaf of the very next handshake, through the network watch', async () => {
    rig.writeConfig({ network: { lan: true } });
    const home = { name: 'Home', gateway: 'aa-bb-cc-dd-ee-01' };
    const timers = makeManualTimers();
    const interfaces = { current: wifi(DEVICE_ADDRESS) };
    const { local } = await rig.start(interfaces, {
      lanHost: DEVICE_ADDRESS,
      httpsPort: await freePort(),
      network: {
        probe: makeFakeNetworkProbe(home),
        records: makeMemoryNetworkRecords({ known: [home] }),
        timers,
      },
    });
    const leafFile = join(rig.dataDir(), 'tls', 'leaf.crt');
    const names = (): string =>
      new X509Certificate(readFileSync(leafFile, 'utf8')).subjectAltName ?? '';
    expect(names()).not.toContain('127.0.0.3');
    const httpsPort = (await local.https.status()).port ?? 0;

    interfaces.current = wifi(DEVICE_ADDRESS, '127.0.0.3');
    timers.advance(NETWORK_CHECK_MS);
    await waitFor(
      () => names().includes('IP Address:127.0.0.3'),
      'the leaf to name the new address',
    );

    // the door presents it already: no connection came before this one
    const presented = await new Promise<string>((resolve, reject) => {
      const socket = connect(
        { host: DEVICE_ADDRESS, port: httpsPort, rejectUnauthorized: false },
        () => {
          const alt = socket.getPeerCertificate().subjectaltname ?? '';
          socket.destroy();
          resolve(alt);
        },
      );
      socket.on('error', reject);
    });
    expect(presented).toContain('IP Address:127.0.0.3');
  });
});
