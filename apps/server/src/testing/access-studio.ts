import { ACCESS_STATUS_PATH, ACCESS_UNLOCK_PATH, RPC_PREFIX } from '@onart/contracts';
import { beforeEach, expect } from 'vitest';

import { cookiePair, rawRequest } from './device-http.ts';
import { noGpu } from './no-gpu.ts';
import { worldHolder } from './studio-world.ts';

import type { RunningStudio } from '../create-app.ts';
import type { Client } from './studio-world.ts';

/** The host name another device reaches the test studio by. */
export const PHONE = 'phone.test';

/** The password the tests of the gate use. */
export const PASSWORD = 'hunter22';

/** A running test studio and the two ways in: the PC and another device. */
export interface Started {
  /** The PC itself: a loopback connection to a loopback Host. */
  local: Client;
  port: number;
  /** Another device's host name, answered by the studio. */
  host: string;
  /** The running studio, for what a test reads from its event store. */
  studio: RunningStudio;
}

/**
 * The studios of the password gate's tests: a temp data folder per test, a clock the test moves by hand and a
 * `startStudio` whose studio answers the host {@link PHONE} as another device. Call it once at the top of a test file.
 */
export const useAccessStudio = () => {
  const kit = worldHolder({ prefix: 'server-access' }).use();
  const time = { at: Date.UTC(2026, 9, 20, 12) };
  const accessClock = { now: () => new Date(time.at) };

  beforeEach(() => {
    time.at = Date.UTC(2026, 9, 20, 12);
  });

  return {
    /** The studio's clock (device ages, the waits after wrong passwords). */
    time,
    /** The test's data folder. */
    dataDir: () => kit.base(),
    /** A studio on port 0 that answers {@link PHONE}, with the password set and switched on when `password` is given. */
    startStudio: async (password?: string): Promise<Started> => {
      const { studio, client: local } = await kit.start({
        dataDir: kit.base(),
        options: { gpu: noGpu, accessClock, models: { roots: [] } },
      });
      await local.settings.set({ network: { allowedHosts: [PHONE] } });
      if (password !== undefined) {
        await local.settings.set({ access: { password, passwordOn: true } });
      }
      return { local, port: studio.port, host: PHONE, studio };
    },
  };
};

/** The unlock call as another device. */
export const unlock = (s: Started, password: string, headers: Record<string, string> = {}) =>
  rawRequest({
    port: s.port,
    host: s.host,
    method: 'POST',
    path: ACCESS_UNLOCK_PATH,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ password }),
  });

/** Enters the right password as another device and returns its cookie. */
export const enter = async (s: Started): Promise<string> => {
  const answer = await unlock(s, PASSWORD);
  expect(answer.status).toBe(200);
  return cookiePair(answer.cookies[0] ?? '');
};

/** A `GET` as another device, with its cookie when it has one. */
export const get = (s: Started, path: string, cookie?: string) =>
  rawRequest({
    port: s.port,
    host: s.host,
    path,
    ...(cookie === undefined ? {} : { headers: { cookie } }),
  });

/** `events` as another device: the status only (the stream itself never ends). */
export const events = (s: Started, cookie?: string) =>
  rawRequest({
    port: s.port,
    host: s.host,
    method: 'POST',
    path: `${RPC_PREFIX}/events`,
    headers: {
      'content-type': 'application/json',
      'last-event-id': '0',
      ...(cookie === undefined ? {} : { cookie }),
    },
    body: JSON.stringify({ json: null }),
    headOnly: true,
  });

/** The answer of the access status call as another device. */
export const status = async (s: Started, cookie?: string): Promise<unknown> =>
  JSON.parse((await get(s, ACCESS_STATUS_PATH, cookie)).text) as unknown;
