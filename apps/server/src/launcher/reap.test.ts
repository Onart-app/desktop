import { describe, expect, it } from 'vitest';

import { factsOf } from '../testing/launcher-world.ts';
import { reap } from './reap.ts';

import type { ReapDeps } from './reap.ts';
import type { ProcessFacts, ProcessInfo } from '@onart/core';

const T0 = '2026-10-16T10:00:00.000Z';

/** A process table that kills what it is asked to and remembers the PIDs. */
const machine = (running: readonly ProcessFacts[]) => {
  const table = new Map(running.map((facts) => [facts.pid, facts]));
  const killed: number[] = [];
  const processes: ProcessInfo = {
    describe: (pid) => Promise.resolve(table.get(pid)),
    portOwner: () => Promise.resolve(undefined),
    tree: () => Promise.resolve([]),
    terminate: (expected) => {
      killed.push(expected.pid);
      table.delete(expected.pid);
      return Promise.resolve('terminated');
    },
  };
  return { processes, killed };
};

describe('the launcher’s reap', () => {
  it('ends each recorded process that still is the recorded one, never a PID another program has now, and clears the records', async () => {
    const studio = factsOf(10, 'E:\\Studio\\node.exe', T0);
    const interpreter = factsOf(21, 'E:\\Studio\\python.exe', T0);
    // the engine launcher's PID was given to another program since the record was written
    const reused = factsOf(20, 'C:\\Windows\\notepad.exe', '2026-11-01T00:00:00.000Z');
    const llama = factsOf(30, 'E:\\Studio\\llama-server.exe', T0);
    const { processes, killed } = machine([studio, interpreter, reused, llama]);
    const cleared: string[] = [];
    const deps: ReapDeps = {
      processes,
      records: {
        file: 'studio.pid',
        read: () =>
          Promise.resolve({ pid: 10, startedAt: T0, exePath: studio.exePath ?? '', port: 9240 }),
        write: () => Promise.resolve(),
        remove: () => {
          cleared.push('studio');
          return Promise.resolve();
        },
      },
      engine: {
        read: () =>
          Promise.resolve({
            port: 9241,
            launcher: factsOf(20, 'E:\\Studio\\python.exe', T0),
            interpreter,
            recordedAt: T0,
          }),
        clear: () => {
          cleared.push('engine');
          return Promise.resolve();
        },
      },
      llm: {
        read: () =>
          Promise.resolve({
            pid: 30,
            facts: llama,
            port: 9250,
            model: 'm',
            startedAt: T0,
            logOffset: 0,
          }),
        clear: () => {
          cleared.push('assistant');
          return Promise.resolve();
        },
      },
    };
    const result = await reap(deps);
    expect(killed.sort()).toEqual([10, 21, 30]);
    expect(result).toEqual({
      state: 'reaped',
      ended: ['studio', 'engine', 'assistant'],
      failed: [],
    });
    expect(cleared).toEqual(['studio', 'engine', 'assistant']);
  });
});
