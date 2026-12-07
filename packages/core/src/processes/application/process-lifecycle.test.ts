import { describe, expect, it } from 'vitest';

import { makeFakeProcessInfo } from '../testing/index.ts';
import {
  endByFacts,
  killRun,
  makeSerialLane,
  reapRecordedProcess,
  unattached,
} from './process-lifecycle.ts';

import type { ProcessFacts } from '../domain/process-facts.ts';
import type { Killable, StuckHolder } from './process-lifecycle.ts';

const facts = (pid: number, exePath = 'E:\\x\\server.exe'): ProcessFacts => ({
  pid,
  parentPid: 1,
  exePath,
  commandLine: 'server',
  startedAt: '2026-10-19T10:00:00.000Z',
});

/** A record store in memory, and the errors the supervisor would hear. */
const world = (record?: ProcessFacts) => {
  const stored: { current: { facts: ProcessFacts } | undefined } = {
    current: record === undefined ? undefined : { facts: record },
  };
  const errors: unknown[] = [];
  return {
    stored,
    errors,
    info: makeFakeProcessInfo(),
    onError: (error: unknown) => errors.push(error),
    records: {
      read: () => Promise.resolve(stored.current),
      clear: () => {
        stored.current = undefined;
        return Promise.resolve();
      },
    },
  };
};

describe('the shared lifecycle of a supervised process', () => {
  it('runs work one at a time in order, and a failure does not block what follows', async () => {
    const lane = makeSerialLane();
    const seen: string[] = [];
    const first = lane.run(async () => {
      await Promise.resolve();
      seen.push('first');
      throw new Error('boom');
    });
    const second = lane.run(() => {
      seen.push('second');
      return Promise.resolve(2);
    });
    await expect(first).rejects.toThrow('boom');
    expect(await second).toBe(2);
    await lane.settled();
    expect(seen).toEqual(['first', 'second']);
  });

  it('clears the record only once the process is gone, and remembers one that is not', async () => {
    const w = world(facts(10));
    const holder: StuckHolder<never> = { stuck: undefined };
    const run: Killable<never> = unattached(facts(10));
    run.planned = false;

    expect(await killRun(holder, w, run, () => Promise.resolve(false))).toBe(false);
    expect(run.planned).toBe(true);
    expect(holder.stuck).toBe(run);
    expect(w.stored.current).toBeDefined();

    expect(await killRun(holder, w, run, () => Promise.resolve(true))).toBe(true);
    expect(holder.stuck).toBeUndefined();
    expect(w.stored.current).toBeUndefined();
  });

  it('ends a process by its facts; a PID that is someone else’s now counts as gone, a kill that throws does not', async () => {
    const w = world();
    w.info.add(facts(20, 'C:\\other.exe'));
    expect(await endByFacts(w, facts(20))).toBe(true);
    expect(w.info.terminated).toEqual([]);

    w.info.terminate = () => Promise.reject(new Error('access denied'));
    expect(await endByFacts(w, facts(21))).toBe(false);
    expect(w.errors).toHaveLength(1);
  });

  it('reaps the process a record names, and keeps the record of one it cannot end', async () => {
    const live = world(facts(30));
    live.info.add(facts(30));
    expect(await reapRecordedProcess(live)).toBeUndefined();
    expect(live.info.terminated).toEqual([30]);
    expect(live.stored.current).toBeUndefined();

    const stuck = world(facts(31));
    stuck.info.add(facts(31));
    stuck.info.terminate = () => Promise.reject(new Error('access denied'));
    expect(await reapRecordedProcess(stuck)).toEqual(facts(31));
    expect(stuck.stored.current).toBeDefined();

    expect(await reapRecordedProcess(world())).toBeUndefined();
  });
});
