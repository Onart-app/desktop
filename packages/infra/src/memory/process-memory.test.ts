import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { afterEach, describe, expect, it } from 'vitest';

import {
  IDLE_END_MS,
  MAX_FAILURES,
  PAUSE_MS,
  REPLY_LIMIT_MS,
  SAMPLE_MAX_AGE_MS,
  makeProcessMemory,
} from './process-memory.ts';
import { startPowerShellReader } from './process-reader.ts';

import type { ReaderEvents, StartReader } from './process-reader.ts';
import type { OwnRoot, Timers } from '@onart/core';

const START_MS = Date.parse('2026-10-24T10:00:00.000Z');
const ROOTS: OwnRoot[] = [{ pid: 100, startedAt: null }];
const ROW = [
  100,
  1,
  '2026-10-24T09:00:00.000Z',
  3 * 1024 * 1024,
  'node.exe',
  5 * 1024 * 1024,
  2 * 1024 * 1024,
];
const LINE = JSON.stringify([
  ROW,
  [200, 100, '2026-10-24T09:01:00.000Z', 1024 * 1024, 'python.exe', 4 * 1024 * 1024, -1],
]);

/** Lets the sampler's promises run (the fakes answer at once). */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** A reader process that only counts what it was asked and lets the test speak for it. */
interface FakeReader extends ReaderEvents {
  asks: number;
  ended: boolean;
}

/** Timers moved by hand: `advance` runs what came due. */
const makeTimers = (): Timers & { advance(ms: number): void } => {
  let now = 0;
  const pending = new Set<{ at: number; run: () => void }>();
  return {
    after: (ms, run) => {
      const timer = { at: now + ms, run };
      pending.add(timer);
      return () => {
        pending.delete(timer);
      };
    },
    advance: (ms) => {
      now += ms;
      for (const timer of [...pending]) {
        if (timer.at <= now && pending.delete(timer)) timer.run();
      }
    },
  };
};

/** The sampler over a fake reader, a clock and timers moved by hand. */
const makeWorld = () => {
  let nowMs = START_MS;
  const timers = makeTimers();
  const readers: FakeReader[] = [];
  const warnings: string[] = [];
  const start: StartReader = (events) => {
    const reader: FakeReader = { ...events, asks: 0, ended: false };
    readers.push(reader);
    return {
      ask: () => {
        reader.asks += 1;
      },
      end: () => {
        reader.ended = true;
      },
    };
  };
  const memory = makeProcessMemory({
    roots: () => Promise.resolve(ROOTS),
    clock: { now: () => new Date(nowMs) },
    timers,
    start,
    supported: true,
    warn: (message) => warnings.push(message),
  });
  return {
    memory,
    readers,
    warnings,
    /** The studio asks for the table; the refresh it starts gets as far as its reader (the roots are read first). */
    ask: async () => {
      const reading = memory.read();
      await settle();
      return reading;
    },
    /** The reader that was started last. */
    reader: (): FakeReader => {
      const last = readers.at(-1);
      if (last === undefined) throw new Error('no reader was started');
      return last;
    },
    /** The reader compiles, hears the ask and answers with `line`. */
    answer: async (line: string = LINE): Promise<void> => {
      const last = readers.at(-1);
      last?.ready();
      last?.reply(line);
      await settle();
    },
    advance: (ms: number): void => {
      nowMs += ms;
      timers.advance(ms);
    },
  };
};

describe('makeProcessMemory', () => {
  it('starts the reader on the first ask, answers null until it replies, then the sample with the roots', async () => {
    const world = makeWorld();

    expect(await world.ask()).toBeNull();
    expect(world.readers).toHaveLength(1);
    await world.answer();

    const reading = await world.ask();
    expect(reading?.roots).toEqual(ROOTS);
    expect(reading?.samples).toEqual([
      {
        pid: 100,
        parentPid: 1,
        startedAt: '2026-10-24T09:00:00.000Z',
        privateMb: 3,
        workingMb: 5,
        vramMb: 2,
        name: 'node.exe',
      },
      {
        pid: 200,
        parentPid: 100,
        startedAt: '2026-10-24T09:01:00.000Z',
        privateMb: 1,
        workingMb: 4,
        name: 'python.exe',
      },
    ]);
  });

  it('reads once for asks within 5 s, then serves the old sample while one refresh runs', async () => {
    const world = makeWorld();
    await world.ask();
    await world.answer();
    const first = world.reader().asks;

    world.advance(SAMPLE_MAX_AGE_MS - 1);
    const young = await world.ask();
    expect(world.reader().asks).toBe(first);

    world.advance(1);
    const old = await world.ask();
    await world.ask();
    expect(world.reader().asks).toBe(first + 1);
    expect(old).toBe(young);

    world.reader().reply(JSON.stringify([ROW]));
    await settle();
    expect((await world.ask())?.samples).toHaveLength(1);
    expect(world.readers).toHaveLength(1);
  });

  it('serves every poll of a window from the one long-lived reader: no second start, one ask a poll, the card’s counter in each answer', async () => {
    const world = makeWorld();
    await world.ask();
    await world.answer();

    for (let poll = 0; poll < 6; poll += 1) {
      world.advance(SAMPLE_MAX_AGE_MS);
      await world.ask();
      world.reader().reply(LINE);
      await settle();
    }

    expect(world.readers).toHaveLength(1);
    expect(world.reader().asks).toBe(7);
    expect((await world.ask())?.samples[0]?.vramMb).toBe(2);
  });

  it('ends the reader after 60 s with no ask but keeps the sample; the next ask serves it and starts a new reader', async () => {
    const world = makeWorld();
    await world.ask();
    await world.answer();

    world.advance(IDLE_END_MS);

    expect(world.reader().ended).toBe(true);
    expect((await world.ask())?.samples).toHaveLength(2);
    expect(world.readers).toHaveLength(2);
  });

  it('ends a reader whose reply is late by its handle, and the next ask starts another', async () => {
    const world = makeWorld();
    await world.ask();
    world.reader().ready();
    await settle();

    world.advance(REPLY_LIMIT_MS);

    expect(world.reader().ended).toBe(true);
    await world.ask();
    expect(world.readers).toHaveLength(2);
    // the first reader's late reply is not heard
    world.readers[0]?.reply(LINE);
    await settle();
    expect(await world.ask()).toBeNull();
  });

  it('stops for ten minutes after three failures in a row, saying so once, then tries again', async () => {
    const world = makeWorld();
    for (let failure = 0; failure < MAX_FAILURES; failure += 1) {
      await world.ask();
      world.reader().exit();
    }

    expect(world.warnings).toHaveLength(1);
    const started = world.readers.length;
    world.advance(PAUSE_MS - 1);
    expect(await world.ask()).toBeNull();
    expect(world.readers).toHaveLength(started);

    world.advance(1);
    await world.ask();
    expect(world.readers).toHaveLength(started + 1);
    await world.answer();
    expect(await world.ask()).not.toBeNull();
  });

  it('counts a line that is no reading as a failure', async () => {
    const world = makeWorld();
    await world.ask();
    await world.answer('Add-Type : something went wrong');

    expect(world.reader().ended).toBe(true);
    expect(await world.ask()).toBeNull();
  });

  it('ends the reader at stop and answers nothing after', async () => {
    const world = makeWorld();
    await world.ask();
    await world.answer();

    world.memory.stop();

    expect(world.reader().ended).toBe(true);
    expect(await world.ask()).toBeNull();
    expect(world.readers).toHaveLength(1);
  });
});

describe.skipIf(process.platform !== 'win32')('the PowerShell reader on this PC', () => {
  let folder: string | undefined;
  afterEach(async () => {
    if (folder !== undefined) await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  });

  it('sees this very process with its parent and its memory, and its reader leaves when stopped', async () => {
    folder = await mkdtemp(join(tmpdir(), 'infra-process-memory-'));
    const memory = makeProcessMemory({
      roots: () => Promise.resolve([{ pid: process.pid, startedAt: null }]),
      clock: { now: () => new Date() },
      timers: { after: () => () => undefined },
      start: startPowerShellReader(folder),
    });
    let reading = memory.read();
    await waitFor(() => {
      reading = memory.read();
      return reading !== null;
    }, 'the first reading');

    const self = reading?.samples.find((sample) => sample.pid === process.pid);
    expect(self).toMatchObject({ parentPid: process.ppid });
    expect(self?.privateMb).toBeGreaterThan(5);
    expect(self?.workingMb).toBeGreaterThanOrEqual(self?.privateMb ?? Infinity);
    expect(
      Math.abs(Date.parse(self?.startedAt ?? '') - (Date.now() - process.uptime() * 1000)),
    ).toBeLessThan(5000);
    const reader = reading?.samples.find(
      (sample) => sample.parentPid === process.pid && /^powershell\.exe$/i.test(sample.name),
    );
    expect(reader).toBeDefined();

    memory.stop();

    await waitFor(() => {
      try {
        process.kill(reader?.pid ?? 0, 0);
        return false;
      } catch {
        // no such process any more: the reader left with its stdin
        return true;
      }
    }, 'the reader to leave');
  });
});
