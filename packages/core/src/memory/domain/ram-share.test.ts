import { describe, expect, it } from 'vitest';

import { fakeProcess } from '../testing/index.ts';
import { ramShareOf } from './ram-share.ts';

import type { OwnRoot, ProcessReading, ProcessSample } from './ram-share.ts';

const LATER = '2026-10-24T09:30:00.000Z';

/** A process that started at `startedAt`, not at the fakes' common start. */
const startedAt = (start: string, sample: ProcessSample): ProcessSample => ({
  ...sample,
  startedAt: start,
});
/** 64 GB, 40 GB used. */
const RAM = { totalMb: 65_536, freeMb: 25_536 };

const readingOf = (
  samples: ProcessReading['samples'],
  roots: readonly OwnRoot[] = [{ pid: 100, startedAt: null }],
): ProcessReading => ({ at: '2026-10-24T10:00:00.000Z', samples, roots });

/** The server (100) with an engine child, and a browser that is not ours. */
const table = [
  fakeProcess(100, 1, 'node.exe', 150),
  startedAt(LATER, fakeProcess(200, 100, 'python.exe', 300)),
  fakeProcess(900, 1, 'chrome.exe', 8000),
  fakeProcess(901, 900, 'chrome.exe', 4000),
  fakeProcess(950, 1, 'Code.exe', 2000),
];

describe('ramShareOf', () => {
  it('counts the studio’s own processes even with no model loaded, and the rest as the others’', () => {
    const share = ramShareOf(RAM, readingOf(table), 0);

    expect(share.onartMb).toBe(450);
    expect(share.modelsMb).toBe(0);
    expect(share.oursFrom).toBe('processes');
    expect(share.othersMb).toBe(40_000 - 450);
    expect(share.processes).toEqual([
      { pid: 200, name: 'python.exe', mb: 300 },
      { pid: 100, name: 'node.exe', mb: 150 },
    ]);
  });

  it('keeps a model held in RAM inside the studio’s figure, never below it', () => {
    // the weights are mapped outside the private set: the models’ share is the bigger figure
    expect(ramShareOf(RAM, readingOf(table), 6000).onartMb).toBe(6000);
    // the weights are inside the private set already: the processes’ sum stands
    expect(ramShareOf(RAM, readingOf(table), 200).onartMb).toBe(450);
  });

  it('leaves out a root whose PID another start now holds, and a child older than its parent', () => {
    const reused = readingOf(
      [
        fakeProcess(100, 1, 'node.exe', 150),
        // the engine’s recorded PID, reused by another program that started later
        startedAt(LATER, fakeProcess(300, 1, 'notepad.exe', 50)),
        // a leftover whose parent PID is the server’s but which started before the server
        startedAt('2026-10-24T08:00:00.000Z', fakeProcess(400, 100, 'old.exe', 70)),
        startedAt(LATER, fakeProcess(500, 300, 'child-of-reused.exe', 90)),
      ],
      [
        { pid: 100, startedAt: null },
        { pid: 300, startedAt: '2026-10-24T09:10:00.000Z' },
      ],
    );

    const share = ramShareOf(RAM, reused, 0);

    expect(share.processes.map((process) => process.pid)).toEqual([100]);
    expect(share.onartMb).toBe(150);
  });

  it('follows a recorded root to its children, and matches the start to the millisecond', () => {
    const adopted = readingOf(
      [
        fakeProcess(100, 1, 'node.exe', 150),
        startedAt(LATER, fakeProcess(700, 1, 'python.exe', 500)),
        startedAt(LATER, fakeProcess(701, 700, 'python.exe', 250)),
        startedAt(LATER, fakeProcess(710, 1, 'python.exe', 40)),
      ],
      [
        { pid: 100, startedAt: null },
        { pid: 700, startedAt: LATER },
        { pid: 710, startedAt: '2026-10-24T09:30:00.001Z' },
      ],
    );

    const share = ramShareOf(RAM, adopted, 0);

    expect(share.processes.map((process) => process.pid).sort()).toEqual([100, 700, 701]);
    expect(share.onartMb).toBe(900);
  });

  it('names the others by image, grouped, the biggest first and at most five', () => {
    const many = readingOf([
      fakeProcess(100, 1, 'node.exe', 150),
      fakeProcess(900, 1, 'chrome.exe', 8000),
      fakeProcess(901, 900, 'chrome.exe', 4000),
      fakeProcess(950, 1, 'Code.exe', 9000),
      ...['a', 'b', 'c', 'd', 'e', 'f'].map((letter, index) =>
        fakeProcess(1000 + index, 1, `${letter}.exe`, 100 + index),
      ),
    ]);

    const others = ramShareOf(RAM, many, 0).holders.find((holder) => holder.who === 'others');

    expect(others?.names).toEqual(['chrome.exe', 'Code.exe', 'f.exe', 'e.exe', 'd.exe']);
  });

  it('says the models’ share alone when there is no process table, and no holder named', () => {
    const share = ramShareOf(RAM, null, 2400);

    expect(share).toMatchObject({
      onartMb: 2400,
      modelsMb: 2400,
      oursFrom: 'models',
      othersMb: 40_000 - 2400,
      processes: [],
    });
    expect(share.holders).toEqual([
      { who: 'ours', mb: 2400, names: [] },
      { who: 'others', mb: 40_000 - 2400, names: [] },
    ]);
  });
});
