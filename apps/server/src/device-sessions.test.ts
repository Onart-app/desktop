import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { newDeviceToken } from './access-password.ts';
import { openDeviceSessions } from './device-sessions.ts';

import type { Logger } from 'pino';

const DAY = 24 * 60 * 60 * 1000;
const log = { warn: () => undefined } as unknown as Logger;

let dir: string;
const time = { at: Date.UTC(2026, 9, 20) };
const clock = { now: () => new Date(time.at) };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-devices-'));
  time.at = Date.UTC(2026, 9, 20);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('the remembered devices', () => {
  it("knows a device by its token under the password it entered, and keeps only the token's hash", async () => {
    const sessions = openDeviceSessions({ dataDir: dir, clock, log });
    const token = newDeviceToken();
    await sessions.add(token, 'fp1');
    expect(sessions.check(token, 'fp1')).toBe(true);
    expect(sessions.check(token, 'fp2')).toBe(false);
    expect(sessions.check(newDeviceToken(), 'fp1')).toBe(false);
    expect(sessions.check(undefined, 'fp1')).toBe(false);
    expect(readFileSync(join(dir, 'devices.json'), 'utf8')).not.toContain(token);
  });

  it('survives a restart', async () => {
    const token = newDeviceToken();
    await openDeviceSessions({ dataDir: dir, clock, log }).add(token, 'fp1');
    expect(openDeviceSessions({ dataDir: dir, clock, log }).check(token, 'fp1')).toBe(true);
  });

  it('forgets a device after 180 days', async () => {
    const sessions = openDeviceSessions({ dataDir: dir, clock, log });
    const token = newDeviceToken();
    await sessions.add(token, 'fp1');
    time.at += 179 * DAY;
    expect(sessions.check(token, 'fp1')).toBe(true);
    // the check wrote the last-seen time in the background: once settled it is on disk, and nothing writes after the test
    await sessions.settled();
    expect(readFileSync(join(dir, 'devices.json'), 'utf8')).toContain(
      `"lastSeen":${String(time.at)}`,
    );
    time.at += 2 * DAY;
    expect(sessions.check(token, 'fp1')).toBe(false);
  });

  it('drops the devices of an older password when a new device enters', async () => {
    const sessions = openDeviceSessions({ dataDir: dir, clock, log });
    await sessions.add(newDeviceToken(), 'old');
    await sessions.add(newDeviceToken(), 'old');
    expect(sessions.count()).toBe(2);
    await sessions.add(newDeviceToken(), 'new');
    expect(sessions.count()).toBe(1);
  });

  it('keeps at most 50 devices, the least recently seen going first', async () => {
    const sessions = openDeviceSessions({ dataDir: dir, clock, log });
    const first = newDeviceToken();
    await sessions.add(first, 'fp');
    for (let i = 0; i < 55; i += 1) {
      time.at += 1000;
      await sessions.add(newDeviceToken(), 'fp');
    }
    expect(sessions.count()).toBe(50);
    expect(sessions.check(first, 'fp')).toBe(false);
  });

  it('starts empty on a damaged file', () => {
    writeFileSync(join(dir, 'devices.json'), '{ not json', 'utf8');
    expect(openDeviceSessions({ dataDir: dir, clock, log }).count()).toBe(0);
  });
});
