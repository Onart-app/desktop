import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { fileLeftovers } from './leftovers.ts';

import type { ProcessFacts, ProcessLook } from './process-look.ts';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const STARTED = '2026-10-20T08:00:00.000Z';
const facts = (exe: string, startedAt = STARTED): ProcessFacts => ({
  startedAt,
  exePath: `E:\\Studio\\${exe}`,
});

/** A data folder whose `run` folder holds the records of the four kinds. */
const dataDir = (files: Record<string, unknown>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'leftovers-'));
  made.push(dir);
  mkdirSync(join(dir, 'run'), { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, 'run', name), JSON.stringify(content));
  }
  return dir;
};

/** A process table: what runs, by PID. */
const table = (running: Record<number, ProcessFacts>): ProcessLook => ({
  alive: (pid) => pid in running,
  describe: (pid) => Promise.resolve(running[pid]),
});

const processFacts = (pid: number, exe: string) => ({
  pid,
  parentPid: 1,
  commandLine: null,
  ...facts(exe),
});

describe('the check of what of ours still runs', () => {
  const records = {
    'studio.pid': { pid: 10, port: 9240, startedAt: STARTED, exePath: 'E:\\Studio\\node.exe' },
    'engine.json': {
      port: 9241,
      launcher: processFacts(20, 'python.exe'),
      interpreter: processFacts(21, 'python.exe'),
      recordedAt: STARTED,
    },
    'llm.json': { pid: 30, facts: processFacts(30, 'llama-server.exe'), port: 9250 },
    'mcp.json': null,
  };

  it('names each recorded process that lives as the very process, and nothing else', async () => {
    const running = table({
      10: facts('node.exe'),
      21: facts('python.exe'),
      // another program got this PID since the record was written
      30: facts('llama-server.exe', '2026-11-01T00:00:00.000Z'),
    });
    expect(await fileLeftovers(dataDir(records), running).find()).toEqual([
      { kind: 'studio', pid: 10 },
      { kind: 'engine', pid: 21 },
    ]);
  });

  it('finds nothing once the processes are gone, and counts a process it cannot look at as running', async () => {
    const dir = dataDir(records);
    expect(await fileLeftovers(dir, table({})).find()).toEqual([]);
    const blind: ProcessLook = {
      alive: (pid) => pid === 30,
      describe: () => Promise.reject(new Error('timed out')),
    };
    expect(await fileLeftovers(dir, blind).find()).toEqual([{ kind: 'assistant', pid: 30 }]);
  });

  it('counts a studio record it cannot read now as running, so a quit never says that nothing is left on a guess', async () => {
    const dir = dataDir({});
    // a folder where the file should be: the read fails with something other than «no such file»
    mkdirSync(join(dir, 'run', 'studio.pid'));
    expect(await fileLeftovers(dir, table({})).find()).toEqual([
      { kind: 'studio', pid: undefined },
    ]);
  });
});
