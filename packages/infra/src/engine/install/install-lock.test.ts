import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeSandbox } from './fake-machine.ts';
import { acquireInstallLock, refuseHeldInstallLock } from './install-lock.ts';

import type { Sandbox } from './fake-machine.ts';

let box: Sandbox;
let file: string;
beforeEach(() => {
  box = makeSandbox();
  file = join(box.home, 'install.lock');
});
afterEach(async () => {
  await box.cleanup();
});

describe('install lock', () => {
  it('is created exclusively and names the holder', async () => {
    const lock = await acquireInstallLock(box.home, file, {
      pid: 7,
      now: () => new Date('2026-10-17T10:00:00Z'),
    });
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      pid: 7,
      startedAt: '2026-10-17T10:00:00.000Z',
    });
    await expect(
      acquireInstallLock(box.home, file, { pid: 8, processAlive: () => true }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await lock.release();
    expect(existsSync(file)).toBe(false);
  });

  it('does not delete a lock that another install has since taken', async () => {
    const first = await acquireInstallLock(box.home, file, { pid: 7 });
    writeFileSync(file, JSON.stringify({ pid: 9, startedAt: 'later', token: 'theirs' }));
    await first.release();
    expect(existsSync(file)).toBe(true);
  });

  it('replaces the lock of a dead process but not an unreadable one', async () => {
    const lock = await acquireInstallLock(box.home, file, { pid: 7 });
    await lock.release();
    writeFileSync(file, JSON.stringify({ pid: 1234, startedAt: 'then', token: 't' }));
    const taken = await acquireInstallLock(box.home, file, { pid: 8, processAlive: () => false });
    expect((JSON.parse(readFileSync(file, 'utf8')) as { pid: number }).pid).toBe(8);
    await taken.release();
    writeFileSync(file, 'half a wr');
    await expect(acquireInstallLock(box.home, file, { pid: 8 })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('can be inspected without taking it', async () => {
    mkdirSync(box.home, { recursive: true });
    await refuseHeldInstallLock(file);
    writeFileSync(file, JSON.stringify({ pid: 1234, startedAt: 'then', token: 't' }));
    await expect(refuseHeldInstallLock(file, { processAlive: () => true })).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await refuseHeldInstallLock(file, { processAlive: () => false });
    expect(existsSync(file)).toBe(true);
  });

  it('treats a reused PID as stale: the process started after the lock was written', async () => {
    mkdirSync(box.home, { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({ pid: 5, startedAt: '2026-10-17T10:00:00.000Z', token: 't' }),
    );
    const base = { processAlive: () => true };
    await expect(
      refuseHeldInstallLock(file, {
        ...base,
        processStartedAt: () => Promise.resolve('2026-10-17T09:00:00.000Z'),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await refuseHeldInstallLock(file, {
      ...base,
      processStartedAt: () => Promise.resolve('2026-10-17T11:00:00.000Z'),
    });
    await refuseHeldInstallLock(file, {
      ...base,
      processStartedAt: () => Promise.resolve(undefined),
    });
    // A failed query keeps the lock held.
    await expect(
      refuseHeldInstallLock(file, {
        ...base,
        processStartedAt: () => Promise.reject(new Error('powershell down')),
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('treats an unreadable lock older than a few seconds as stale', async () => {
    mkdirSync(box.home, { recursive: true });
    writeFileSync(file, '');
    await expect(refuseHeldInstallLock(file)).rejects.toMatchObject({ code: 'CONFLICT' });
    const old = new Date(Date.now() - 60_000);
    utimesSync(file, old, old);
    await refuseHeldInstallLock(file);
    const lock = await acquireInstallLock(box.home, file, { pid: 8 });
    await lock.release();
    expect(existsSync(file)).toBe(false);
  });
});
