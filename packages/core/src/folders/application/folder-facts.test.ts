import { describe, expect, it } from 'vitest';

import { makeFixedClock } from '../../system/testing/index.ts';
import { makeFakeFolderMeter } from '../testing/index.ts';
import { FOLDER_REWEIGH_MS, makeFolderFacts } from './folder-facts.ts';

const FOLDERS = { gallery: 'E:\\Gallery', models: 'E:\\Models', engine: 'E:\\Engine' };
const DATA_DIR = 'E:\\Root\\data';

/** Lets the weighing the facts queued finish. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) {
    await Promise.resolve();
  }
};

const world = (folders: { gallery: string; models?: string; engine: string } = FOLDERS) => {
  const probe = makeFakeFolderMeter({
    [FOLDERS.gallery]: 5_000,
    [FOLDERS.models]: 40_000,
    [FOLDERS.engine]: 9_000,
  });
  const clock = makeFixedClock('2026-11-06T10:00:00.000Z');
  const state = { folders };
  const weighed: number[] = [];
  const errors: unknown[] = [];
  const facts = makeFolderFacts({
    meter: probe,
    clock,
    folders: () => state.folders,
    dataDir: () => DATA_DIR,
    onWeighed: () => weighed.push(weighed.length + 1),
    onError: (error) => errors.push(error),
  });
  return { probe, clock, state, weighed, errors, facts };
};

describe('the folders at rest', () => {
  it('answers at once with no size, weighs each folder in the background and has the sizes at the next call', async () => {
    const w = world();
    const release = w.probe.hold(); // the first weighing waits: the call must not

    const first = await w.facts.read();

    expect(first.gallery).toEqual({ path: FOLDERS.gallery, bytes: null, free: 1_000 });
    expect(first.models?.bytes).toBeNull();
    release();
    await settle();
    expect(w.weighed).toHaveLength(3);
    expect(await w.facts.read()).toEqual({
      gallery: { path: FOLDERS.gallery, bytes: 5_000, free: 1_000 },
      models: { path: FOLDERS.models, bytes: 40_000, free: 1_000 },
      engine: { path: FOLDERS.engine, bytes: 9_000, free: 1_000 },
      data: { path: DATA_DIR, free: 1_000 },
    });
    await w.facts.stop();
  });

  it('reads the free room at every call and keeps the sizes until a folder changes', async () => {
    const w = world();
    await w.facts.read();
    await settle();

    w.probe.setFree(300);
    w.probe.setBytes(FOLDERS.gallery, 6_000);
    expect((await w.facts.read()).gallery).toMatchObject({ bytes: 5_000, free: 300 });
    expect(w.probe.weighed(FOLDERS.gallery)).toBe(1);

    w.probe.setFree(undefined);
    expect((await w.facts.read()).gallery.free).toBeNull();
    await w.facts.stop();
  });

  it('weighs a changed folder again at the next call, no sooner than the pause, and shows the old figure meanwhile', async () => {
    const w = world();
    await w.facts.read();
    await settle();
    w.probe.setBytes(FOLDERS.gallery, 6_000);

    w.facts.changed('gallery');
    await w.facts.read();
    await settle();
    expect(w.probe.weighed(FOLDERS.gallery)).toBe(1); // too soon after the last weighing

    w.clock.set(new Date(Date.parse('2026-11-06T10:00:00.000Z') + FOLDER_REWEIGH_MS).toISOString());
    const release = w.probe.hold();
    expect((await w.facts.read()).gallery.bytes).toBe(5_000);
    release();
    await settle();
    expect((await w.facts.read()).gallery.bytes).toBe(6_000);
    await w.facts.stop();
  });

  it('starts over for a folder that moved, leaves out a models folder that is not there, and shows null for a folder it cannot read', async () => {
    const w = world();
    await w.facts.read();
    await settle();

    w.state.folders = { gallery: 'E:\\Elsewhere', engine: FOLDERS.engine };
    w.probe.setBytes('E:\\Elsewhere', undefined);
    const moved = await w.facts.read();
    expect(moved.gallery).toEqual({ path: 'E:\\Elsewhere', bytes: null, free: 1_000 });
    expect(moved).not.toHaveProperty('models');
    await settle();
    expect((await w.facts.read()).gallery.bytes).toBeNull();
    await w.facts.stop();
  });
});
