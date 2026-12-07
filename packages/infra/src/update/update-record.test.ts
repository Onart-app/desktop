import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeUpdateRecord, updatesFolderOf } from './update-record.ts';

let dataDir: string;

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'update-record-'));
  mkdirSync(updatesFolderOf(dataDir), { recursive: true });
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

const PLAN = { from: '0.1.0', to: '0.2.0', installer: 'Onart-Setup-0.2.0.exe', previous: null };

describe('the update record', () => {
  it('reads as none once withdrawn, so a later install of that version is not judged as this update’s first start', async () => {
    const record = makeUpdateRecord(dataDir);
    await record.handed(PLAN);
    expect(await record.read()).toMatchObject({ state: 'handed', to: '0.2.0' });

    expect(await record.withdraw()).toBe(true);

    expect(await record.read()).toBeUndefined();
    expect(await record.withdraw()).toBe(true); // nothing there: nothing happens
  });

  it('leaves a record the app window has claimed, whose stop is on its way', async () => {
    const record = makeUpdateRecord(dataDir);
    await record.handed(PLAN);
    await record.settle('claimed');

    expect(await record.withdraw()).toBe(false);

    expect(await record.read()).toMatchObject({ state: 'claimed' });
  });

  it('keeps the installer of the running version after a withdrawn record, and names none for another version or a missing file', async () => {
    const record = makeUpdateRecord(dataDir);
    await record.handed(PLAN);
    writeFileSync(join(updatesFolderOf(dataDir), PLAN.installer), 'installer');
    await record.settle('started'); // 0.2.0 started cleanly: its installer is its way back for the next update
    await record.handed({
      from: '0.2.0',
      to: '0.3.0',
      installer: 'Onart-Setup-0.3.0.exe',
      previous: null,
    });

    await record.withdraw(); // that next update never reached its installer

    expect(await record.read()).toBeUndefined();
    expect(await record.keptFor('0.2.0')).toBe(PLAN.installer);
    expect(await record.keptFor('0.1.0')).toBeNull();
    rmSync(join(updatesFolderOf(dataDir), PLAN.installer));
    expect(await record.keptFor('0.2.0')).toBeNull();
  });

  it('leaves a record of a finished update, which names the installer kept for the way back', async () => {
    const record = makeUpdateRecord(dataDir);
    await record.handed(PLAN);
    await record.settle('started');

    await record.withdraw();

    expect(await record.read()).toMatchObject({ state: 'started' });
  });
});
