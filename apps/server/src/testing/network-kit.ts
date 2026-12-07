import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CLIENT_HEADER, SPA_CLIENT_NAME } from '@onart/contracts';
import { afterEach, beforeEach } from 'vitest';

import { loadConfig } from '../config.ts';
import { createApp } from '../create-app.ts';
import { noGpu } from './no-gpu.ts';
import { phoneFetch } from './phone-client.ts';
import { clientFor } from './studio-world.ts';

import type { StudioApp, StudioAppOptions } from '../create-app.ts';
import type { InterfaceMap } from '../network-addresses.ts';

/** A Wi-Fi address of the PC in the tests. */
export const PHONE = '192.168.77.5';

/**
 * The network listener's test seam (`lanHost`): 127.0.0.2 stands in for the home network (a loopback address, so no firewall
 * prompt), and a connection to it is a device that is not the PC.
 */
export const DEVICE_ADDRESS = '127.0.0.2';

/** The interfaces of a PC on a home Wi-Fi: no real adapter is read. */
export const wifi = (...addresses: string[]): InterfaceMap => ({
  'Wi-Fi': addresses.map((address) => ({ address, family: 'IPv4', internal: false })),
  Loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
});

/** The status of `/health` asked on loopback `port` with `host` as the Host header. */
export const healthStatus = async (port: number, host: string): Promise<number> =>
  (
    await phoneFetch(
      port,
      host,
    )(new Request(`http://${host}/health`, { headers: { [CLIENT_HEADER]: SPA_CLIENT_NAME } }))
  ).status;

/**
 * One data folder per test: registers a `beforeEach` that makes it (its name starts with `prefix`) and an `afterEach` that runs
 * `stopAll` (the studios and fakes the test started) and removes it. Returns a reader of the current folder.
 */
export const useTestDataDir = (prefix: string, stopAll: () => Promise<void>): (() => string) => {
  let current = '';
  beforeEach(() => {
    mkdirSync(tmpdir(), { recursive: true });
    current = mkdtempSync(join(tmpdir(), prefix));
  });
  afterEach(async () => {
    await stopAll();
    rmSync(current, { recursive: true, force: true, maxRetries: 5 });
  });
  return () => current;
};

/**
 * What a test of the studio's network needs, one data folder per test: registers its own `beforeEach` / `afterEach` (the
 * folder made, the studios it started stopped, the folder removed), so call it once at the top of the test file.
 */
export const useNetworkRig = () => {
  const apps: StudioApp[] = [];
  const dataDir = useTestDataDir('server-network-', async () => {
    await Promise.all(apps.splice(0).map((app) => app.stop()));
  });

  return {
    /** This test's data folder. */
    dataDir,
    /** A studio the test built itself, to be stopped after it. */
    track: (app: StudioApp): void => {
      apps.push(app);
    },
    /**
     * A studio on loopback port 0 (an explicit port pins loopback) whose PC has `interfaces`. It has no https door unless
     * `extra.httpsPort` names one (a device that comes by http would be sent to it).
     */
    start: async (interfaces: { current: InterfaceMap }, extra: Partial<StudioAppOptions> = {}) => {
      const app = createApp(await loadConfig({ dataDir: dataDir(), port: 0 }), {
        gpu: noGpu,
        interfaces: () => interfaces.current,
        httpsPort: null,
        ...extra,
      });
      apps.push(app);
      const studio = await app.start();
      return { studio, port: studio.port, local: clientFor(studio.url) };
    },
    /** `config.json` as the studio last wrote it; throws while there is none. */
    configFile: (): Record<string, unknown> =>
      JSON.parse(readFileSync(join(dataDir(), 'config.json'), 'utf8')) as Record<string, unknown>,
    /** The config file a studio starts from: access from other devices is off until it says otherwise. */
    writeConfig: (content: object): void => {
      writeFileSync(join(dataDir(), 'config.json'), JSON.stringify(content));
    },
  };
};
