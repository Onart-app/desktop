import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { engineLayout } from './layout.ts';
import { sweepWheels, touchWheels, WHEELS_KEPT_MS } from './wheels-leftovers.ts';

let home = '';
const LAST_USED = Date.parse('2026-10-01T09:00:00.000Z');

beforeEach(() => {
  mkdirSync(tmpdir(), { recursive: true });
  home = mkdtempSync(join(tmpdir(), 'wheels-'));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
});

/** The wheels of a stopped install, last used at `LAST_USED`: one wheel in the folder. */
const leaveWheels = (): string => {
  const { wheelsDir } = engineLayout(home);
  mkdirSync(wheelsDir, { recursive: true });
  writeFileSync(join(wheelsDir, 'torch.whl'), 'wheel');
  utimesSync(wheelsDir, new Date(LAST_USED), new Date(LAST_USED));
  return wheelsDir;
};

describe('the wheels a stopped install keeps', () => {
  it('stay until the set time has passed since the last use, then go', async () => {
    const wheelsDir = leaveWheels();

    const early = await sweepWheels(home, LAST_USED + WHEELS_KEPT_MS - 1);
    const stayed = existsSync(wheelsDir);
    const late = await sweepWheels(home, LAST_USED + WHEELS_KEPT_MS + 1);

    expect([early, stayed, late, existsSync(wheelsDir)]).toEqual([false, true, true, false]);
  });

  it('are never removed while an install holds the home, however old', async () => {
    const wheelsDir = leaveWheels();
    writeFileSync(engineLayout(home).installLock, '{}');

    const removed = await sweepWheels(home, LAST_USED + 10 * WHEELS_KEPT_MS);

    expect([removed, existsSync(wheelsDir)]).toEqual([false, true]);
  });

  it('count their time from the install that used them last', async () => {
    const wheelsDir = leaveWheels();

    await touchWheels(wheelsDir); // an install reads them now

    expect(await sweepWheels(home, LAST_USED + WHEELS_KEPT_MS + 1)).toBe(false);
    expect(existsSync(wheelsDir)).toBe(true);
  });

  it('go after the set time though a lock stayed whose process is gone (a crash, a power cut)', async () => {
    const wheelsDir = leaveWheels();
    const gone = { pid: 2_147_483_000, startedAt: new Date(LAST_USED).toISOString(), token: 't' };
    writeFileSync(engineLayout(home).installLock, `${JSON.stringify(gone)}\n`);

    const removed = await sweepWheels(home, LAST_USED + WHEELS_KEPT_MS + 1);

    expect([removed, existsSync(wheelsDir)]).toEqual([true, false]);
  });

  it('stay while a live process holds the lock', async () => {
    const wheelsDir = leaveWheels();
    const live = { pid: process.pid, startedAt: new Date().toISOString(), token: 't' };
    writeFileSync(engineLayout(home).installLock, `${JSON.stringify(live)}\n`);

    const removed = await sweepWheels(home, LAST_USED + 10 * WHEELS_KEPT_MS);

    expect([removed, existsSync(wheelsDir)]).toEqual([false, true]);
  });
});
