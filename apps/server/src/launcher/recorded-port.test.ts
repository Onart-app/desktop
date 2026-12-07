import { describe, expect, it } from 'vitest';

import { EXE, T0, factsOf } from '../testing/launcher-world.ts';
import { effectivePort } from './recorded-port.ts';

import type { StudioRecord } from './ports.ts';

const record: StudioRecord = { pid: 4000, startedAt: T0, exePath: EXE, port: 9240 };

const pick = (rec: StudioRecord | undefined, alive: boolean, exe = EXE): Promise<number> =>
  effectivePort({
    configured: 9250,
    records: { read: () => Promise.resolve(rec) },
    processes: { describe: (pid) => Promise.resolve(factsOf(pid, exe, T0)) },
    isAlive: () => alive,
  });

describe('effectivePort', () => {
  it('follows a live recorded server that holds another port than the config', async () => {
    expect(await pick(record, true)).toBe(9240);
  });

  it('keeps the configured port without a record, for a dead PID or a reused one', async () => {
    expect(await pick(undefined, true)).toBe(9250);
    expect(await pick(record, false)).toBe(9250);
    expect(await pick(record, true, 'C:\\Windows\\notepad.exe')).toBe(9250);
  });

  it('keeps the configured port when the record agrees', async () => {
    expect(await pick({ ...record, port: 9250 }, true)).toBe(9250);
  });
});
