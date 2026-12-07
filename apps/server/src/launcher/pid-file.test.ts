import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { movingRunRecord, pidFileStore, updateRecordedPort } from './pid-file.ts';

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'pid-file-'));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('pidFileStore', () => {
  const record = {
    pid: 4284,
    startedAt: '2026-10-16T01:23:34.111Z',
    exePath: 'E:\\MyStudio\\node_modules\\.bin\\node.exe',
    port: 9240,
  };

  it('writes <data-dir>/run/studio.pid, reads it back and removes it', async () => {
    const store = pidFileStore(dataDir);
    expect(store.file).toBe(join(dataDir, 'run', 'studio.pid'));
    expect(await store.read()).toBeUndefined();
    await store.write(record);
    expect(await store.read()).toEqual(record);
    await store.remove();
    expect(await store.read()).toBeUndefined();
    await store.remove();
  });

  it('reads a broken or foreign file as no record, so nothing gets killed by it', async () => {
    mkdirSync(join(dataDir, 'run'));
    const store = pidFileStore(dataDir);
    writeFileSync(store.file, 'not json');
    expect(await store.read()).toBeUndefined();
    writeFileSync(store.file, JSON.stringify({ ...record, pid: 'x' }));
    expect(await store.read()).toBeUndefined();
  });
});

describe('updateRecordedPort', () => {
  const record = {
    pid: 4284,
    startedAt: '2026-10-16T01:23:34.111Z',
    exePath: 'E:\\MyStudio\\node_modules\\.bin\\node.exe',
    port: 9240,
  };

  it('moves the record of this process to the folder the studio serves, and leaves another process’s alone', async () => {
    const other = join(dataDir, 'other');
    const old = pidFileStore(dataDir);
    const next = pidFileStore(other);
    await old.write(record);

    const mine = movingRunRecord(4284);
    await mine.release(dataDir);
    expect(await old.read()).toBeUndefined();
    await mine.claim(other, 9301);
    expect(await next.read()).toEqual({ ...record, port: 9301 });

    await old.write({ ...record, pid: 1 });
    await movingRunRecord(4284).release(dataDir);
    expect(await old.read()).toEqual({ ...record, pid: 1 });
  });

  it('names the new port in the record of this process only', async () => {
    const store = pidFileStore(dataDir);
    await updateRecordedPort(store, 4284, 9300);
    expect(await store.read()).toBeUndefined();

    await store.write(record);
    await updateRecordedPort(store, 1, 9300);
    expect(await store.read()).toEqual(record);

    await updateRecordedPort(store, 4284, 9300);
    expect(await store.read()).toEqual({ ...record, port: 9300 });
  });
});
