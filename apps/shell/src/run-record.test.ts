import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { LOOK_TIMEOUT_MS, nodeProcessLook, parseLook } from './process-look.ts';
import { fileRunRecord, readRunRecord, recordState, runRecordFile } from './run-record.ts';

import type { ProcessFacts, ProcessLook } from './process-look.ts';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const tempDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'run-record-'));
  made.push(dir);
  return dir;
};

const FACTS: ProcessFacts = {
  startedAt: '2026-10-20T08:00:00.000Z',
  exePath: 'E:\\Studio\\node.exe',
};
const record = (pid = 4242, port = 9240): string =>
  JSON.stringify({ pid, port, startedAt: FACTS.startedAt, exePath: FACTS.exePath });

/** A look at a process table of one entry; `describeFails` makes the PowerShell call reject. */
const look = (
  table: { pid: number; facts?: ProcessFacts } | undefined,
  describeFails = false,
): ProcessLook => {
  const found = (pid: number): ProcessFacts | undefined =>
    table?.pid === pid ? (table.facts ?? FACTS) : undefined;
  return {
    alive: (pid) => table?.pid === pid,
    describe: (pid) =>
      describeFails
        ? Promise.reject(new Error('PowerShell timed out'))
        : Promise.resolve(found(pid)),
  };
};

const write = (dir: string, text: string): void => {
  mkdirSync(join(dir, 'run'), { recursive: true });
  writeFileSync(runRecordFile(dir), text);
};

describe('readRunRecord', () => {
  it('reads the file the launcher writes', () => {
    expect(runRecordFile(join('E:\\', 'data'))).toBe(join('E:\\', 'data', 'run', 'studio.pid'));
  });

  it('finds no record when the file is missing or is not a record, like the launcher', async () => {
    const dir = tempDir();
    expect(await readRunRecord(runRecordFile(dir))).toEqual({ kind: 'none' });
    write(dir, '{}');
    expect(await readRunRecord(runRecordFile(dir))).toEqual({ kind: 'none' });
    write(dir, 'not json');
    expect(await readRunRecord(runRecordFile(dir))).toEqual({ kind: 'none' });
  });

  it('reads the pid, the port and the facts of a record', async () => {
    const dir = tempDir();
    write(dir, record(7));
    expect(await readRunRecord(runRecordFile(dir))).toEqual({
      kind: 'record',
      pid: 7,
      port: 9240,
      facts: FACTS,
    });
  });

  it('cannot read a path that is not a file: unreadable, not absent', async () => {
    const dir = tempDir();
    mkdirSync(runRecordFile(dir), { recursive: true });
    expect(await readRunRecord(runRecordFile(dir))).toEqual({ kind: 'unreadable' });
  });
});

describe('recordState', () => {
  const read = { kind: 'record', pid: 4242, port: 9240, facts: FACTS } as const;

  it('is absent without a record: an orderly stop is over', async () => {
    expect(await recordState({ kind: 'none' }, look(undefined))).toBe('absent');
  });

  it('is alive while the recorded process lives (a stop under way, a hung server)', async () => {
    expect(await recordState(read, look({ pid: 4242 }))).toBe('alive');
  });

  it('is dead when the recorded PID is gone', async () => {
    expect(await recordState(read, look(undefined))).toBe('dead');
  });

  it('is dead when Windows gave the PID to another program (other image or other start)', async () => {
    const other = { pid: 4242, facts: { ...FACTS, exePath: 'C:\\Adobe\\Photoshop.exe' } };
    expect(await recordState(read, look(other))).toBe('dead');
    const later = { pid: 4242, facts: { ...FACTS, startedAt: '2026-10-20T09:00:00.000Z' } };
    expect(await recordState(read, look(later))).toBe('dead');
  });

  it('compares the image without case and the instant however it is spelled', async () => {
    const same = {
      pid: 4242,
      facts: { exePath: FACTS.exePath.toUpperCase(), startedAt: '2026-10-20T08:00:00Z' },
    };
    expect(await recordState(read, look(same))).toBe('alive');
  });

  it('stays alive when the look at the process failed or the record cannot be read: no restart on a guess', async () => {
    expect(await recordState(read, look({ pid: 4242 }, true))).toBe('alive');
    expect(await recordState({ kind: 'unreadable' }, look(undefined))).toBe('alive');
  });
});

describe('fileRunRecord', () => {
  it('follows the file and the process: absent, alive, dead', async () => {
    const dir = tempDir();
    const table: { pid?: number } = {};
    const state = fileRunRecord(dir, {
      alive: (pid) => table.pid === pid,
      describe: (pid) => Promise.resolve(table.pid === pid ? FACTS : undefined),
    });
    expect(await state.state()).toBe('absent');
    write(dir, record());
    expect(await state.state()).toBe('dead');
    table.pid = 4242;
    expect(await state.state()).toBe('alive');
    rmSync(runRecordFile(dir));
    expect(await state.state()).toBe('absent');
  });

  it('names the port of a record whose process lives, and no port otherwise', async () => {
    const dir = tempDir();
    const table: { pid?: number } = {};
    const state = fileRunRecord(dir, {
      alive: (pid) => table.pid === pid,
      describe: (pid) => Promise.resolve(table.pid === pid ? FACTS : undefined),
    });
    expect(await state.livePort()).toBeUndefined();
    write(dir, record(4242, 9301));
    expect(await state.livePort()).toBeUndefined();
    table.pid = 4242;
    expect(await state.livePort()).toBe(9301);
    write(dir, record(4242, 9302));
    expect(await state.livePort()).toBe(9302);
  });
});

describe('parseLook', () => {
  it('reads one object, nothing as no process, and refuses a process without an image path', () => {
    expect(parseLook('')).toBeUndefined();
    expect(parseLook(JSON.stringify(FACTS))).toEqual(FACTS);
    expect(() => parseLook('{"exePath":null,"startedAt":"x"}')).toThrow();
  });
});

describe.skipIf(process.platform !== 'win32')('nodeProcessLook on this machine', () => {
  it(
    'sees the test process alive with its image and a start time, and a PID that is not there gone',
    async () => {
      expect(nodeProcessLook.alive(process.pid)).toBe(true);
      const found = await nodeProcessLook.describe(process.pid);
      expect(found?.exePath.toLowerCase()).toBe(process.execPath.toLowerCase());
      expect(Number.isNaN(Date.parse(found?.startedAt ?? ''))).toBe(false);
      expect(nodeProcessLook.alive(2_147_483_000)).toBe(false);
    },
    LOOK_TIMEOUT_MS + 5000,
  );
});
