import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  makeEngineRecordFile,
  makeLlmRecordFile,
  makeMcpRecordFile,
  makeShellRecordFile,
} from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { studioRootsOf } from './memory-processes.ts';

let dataDir: string;
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'server-roots-'));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
});

/** The facts a record keeps of a process: only the PID and the start matter here. */
const factsOf = (pid: number, startedAt: string) => ({
  pid,
  parentPid: 1,
  exePath: 'E:\\Studio\\engines\\comfy\\python.exe',
  commandLine: null,
  startedAt,
});

describe('studioRootsOf', () => {
  it('names the server, then every process the run records name, each by its recorded start', async () => {
    const run = join(dataDir, 'run');
    await makeEngineRecordFile(join(run, 'engine.json')).write({
      port: 9241,
      launcher: factsOf(2001, '2026-10-24T09:00:01.000Z'),
      interpreter: factsOf(2002, '2026-10-24T09:00:02.000Z'),
      recordedAt: '2026-10-24T09:00:03.000Z',
    });
    await makeLlmRecordFile(join(run, 'llm.json')).write({
      pid: 3001,
      facts: factsOf(3001, '2026-10-24T09:10:00.000Z'),
      port: 9250,
      model: 'qwen',
      startedAt: '2026-10-24T09:10:01.000Z',
      logOffset: 0,
    });
    await makeMcpRecordFile(join(run, 'mcp.json')).write({
      pid: 4001,
      facts: factsOf(4001, '2026-10-24T09:20:00.000Z'),
      port: 9243,
      startedAt: '2026-10-24T09:20:01.000Z',
    });
    await makeShellRecordFile(join(run, 'shell.json')).write({
      pid: 5001,
      facts: { startedAt: '2026-10-24T09:30:00.000Z', exePath: 'E:\\Studio\\electron.exe' },
      recordedAt: '2026-10-24T09:30:05.000Z',
    });

    expect(await studioRootsOf(dataDir, 1000)()).toEqual([
      { pid: 1000, startedAt: null },
      { pid: 2001, startedAt: '2026-10-24T09:00:01.000Z' },
      { pid: 2002, startedAt: '2026-10-24T09:00:02.000Z' },
      { pid: 3001, startedAt: '2026-10-24T09:10:00.000Z' },
      { pid: 4001, startedAt: '2026-10-24T09:20:00.000Z' },
      { pid: 5001, startedAt: '2026-10-24T09:30:00.000Z' },
    ]);
  });

  it('names the server alone when no process is recorded, or the shell cleared its record at quit', async () => {
    expect(await studioRootsOf(dataDir, 1000)()).toEqual([{ pid: 1000, startedAt: null }]);

    const shell = makeShellRecordFile(join(dataDir, 'run', 'shell.json'));
    await shell.write({
      pid: 5001,
      facts: { startedAt: '2026-10-24T09:30:00.000Z', exePath: 'E:\\Studio\\electron.exe' },
      recordedAt: '2026-10-24T09:30:05.000Z',
    });
    await shell.clear();

    expect(await studioRootsOf(dataDir, 1000)()).toEqual([{ pid: 1000, startedAt: null }]);
  });
});
