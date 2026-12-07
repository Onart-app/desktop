import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { START_LOCK_STALE_MS, startLockStore } from './start-lock.ts';

import type { StartLock } from './ports.ts';

const now0 = Date.parse('2026-10-17T10:00:00.000Z');

let dir: string;
let now: number;
let alive: Set<number>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'start-lock-'));
  now = now0;
  alive = new Set([100, 200]);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A launcher with this PID over the shared data dir and the test's clock. */
const launcher = (pid: number): StartLock =>
  startLockStore({
    dataDir: dir,
    pid,
    isAlive: (candidate) => alive.has(candidate),
    clock: { now: () => new Date(now) },
  });

describe('startLockStore', () => {
  it('lets exactly one of two launchers take the lock until it is released', async () => {
    const first = launcher(100);
    const second = launcher(200);
    const release = await first.tryAcquire();
    expect(release).toBeTypeOf('function');
    expect(await second.tryAcquire()).toBeUndefined();
    expect(await first.tryAcquire()).toBeUndefined();

    await release?.();
    expect(await second.tryAcquire()).toBeTypeOf('function');
  });

  it('records its PID and time in <data-dir>/run/start.lock', async () => {
    const lock = launcher(100);
    await lock.tryAcquire();
    expect(lock.file).toBe(join(dir, 'run', 'start.lock'));
    expect(JSON.parse(readFileSync(lock.file, 'utf8'))).toEqual({
      pid: 100,
      acquiredAt: new Date(now0).toISOString(),
    });
  });

  it('replaces the lock of a launcher that died', async () => {
    await launcher(100).tryAcquire();
    alive.delete(100);
    expect(await launcher(200).tryAcquire()).toBeTypeOf('function');
  });

  it('replaces a lock older than the longest start even though its PID answers (a reused PID)', async () => {
    await launcher(100).tryAcquire();
    now += START_LOCK_STALE_MS + 1;
    expect(await launcher(200).tryAcquire()).toBeTypeOf('function');
  });

  it('keeps a lock whose holder is alive and recent', async () => {
    await launcher(100).tryAcquire();
    now += START_LOCK_STALE_MS - 1000;
    expect(await launcher(200).tryAcquire()).toBeUndefined();
  });

  it('treats a file it cannot read as held until it is old, by its mtime', async () => {
    const lock = launcher(200);
    mkdirSync(join(dir, 'run'));
    writeFileSync(lock.file, '');
    const fresh = new Date(now);
    utimesSync(lock.file, fresh, fresh);
    expect(await lock.tryAcquire()).toBeUndefined();

    now += START_LOCK_STALE_MS + 1000;
    expect(await lock.tryAcquire()).toBeTypeOf('function');
  });

  it('never removes a successor’s lock when a stale holder releases late', async () => {
    const slow = await launcher(100).tryAcquire();
    alive.delete(100);
    const successor = launcher(200);
    expect(await successor.tryAcquire()).toBeTypeOf('function');

    await slow?.();
    expect(readFileSync(successor.file, 'utf8')).toContain('"pid":200');
  });
});
