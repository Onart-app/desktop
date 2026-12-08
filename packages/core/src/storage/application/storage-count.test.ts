import { describe, expect, it } from 'vitest';

import {
  makeFixedClock,
  makeManualTimers,
  makeMemoryEventBus,
  makeMemoryFrames,
} from '../../testing/index.ts';
import { makeFakeDiskWalker, makeFakeDriveProbe } from '../testing/index.ts';
import { STORAGE_ROOM_WAIT_MS } from './drive-rooms.ts';
import { makeStorageCount, STORAGE_SETTLE_MS } from './storage-count.ts';

import type { PlaceSpec } from '../domain/usage.ts';
import type { DriveProbe, ModelFileList, ModelFileRow } from './ports.ts';
import type { ManualTimers } from '../../system/testing/index.ts';

const NOW = '2026-11-16T10:00:00.000Z';

const DESKTOP: PlaceSpec = {
  kind: 'diffusion',
  label: 'checkpoints',
  group: 'C:\\Desktop\\models',
  path: 'C:\\Desktop\\models\\checkpoints',
  readOnly: true,
  owner: 'user',
};
const LORAS: PlaceSpec = {
  kind: 'lora',
  label: 'loras',
  path: 'E:\\Models\\loras',
  readOnly: false,
  owner: 'studio',
};
const PROJECT: PlaceSpec = {
  kind: 'project',
  label: 'Sketches',
  group: 'Work',
  path: 'E:\\Gallery\\work\\sketches',
  readOnly: false,
  owner: 'studio',
  items: 12,
};
const TRASH: PlaceSpec = {
  kind: 'trash',
  label: '_trash',
  path: 'E:\\Gallery\\work\\sketches\\_trash',
  readOnly: false,
  owner: 'studio',
};

const CHECKPOINTS: PlaceSpec = {
  kind: 'diffusion',
  label: 'checkpoints',
  group: 'E:\\Models',
  path: 'E:\\Models\\checkpoints',
  readOnly: false,
  owner: 'studio',
};

/** A catalog file in `folder`, deletable through the model-file delete. */
const modelFile = (
  folder: string,
  name: string,
  bytes: number,
  over: Partial<ModelFileRow> = {},
) => ({
  key: `${folder}\\${name}`.toLowerCase(),
  label: name,
  path: `${folder}\\${name}.safetensors`,
  bytes,
  owner: 'studio' as const,
  readOnly: false,
  usedBy: ['Qwen'],
  free: {
    via: 'model-file' as const,
    model: 'qwen',
    root: 'E:\\Models',
    path: `${name}.safetensors`,
  },
  ...over,
});

const world = (
  specs: readonly PlaceSpec[],
  over: { drives?: DriveProbe; timers?: ManualTimers; files?: ModelFileList } = {},
) => {
  const timers = over.timers ?? makeManualTimers();
  const walker = makeFakeDiskWalker({
    [DESKTOP.path]: { bytes: 500, files: 5, complete: true },
    [LORAS.path]: { bytes: 300, files: 3, complete: true },
    [PROJECT.path]: { bytes: 4_000, files: 40, complete: true },
    [TRASH.path]: { bytes: 70, files: 2, complete: true },
  });
  const clock = makeFixedClock(NOW);
  const bus = makeMemoryEventBus(clock);
  const errors: unknown[] = [];
  const count = makeStorageCount({
    walker,
    drives:
      over.drives ??
      makeFakeDriveProbe({
        'C:': { totalBytes: 1_000_000, freeBytes: 400_000 },
        'E:': { totalBytes: 2_000_000, freeBytes: 900_000 },
      }),
    places: () => Promise.resolve(specs),
    files: over.files,
    frames: makeMemoryFrames(),
    clock,
    timers,
    bus,
    onError: (error) => errors.push(error),
  });
  return { walker, count, bus, errors, timers };
};

describe('the disk usage', () => {
  it('carries, per place, its bytes, drive and read-only flag, and per drive its room and Onart’s bytes', async () => {
    const w = world([DESKTOP, LORAS, PROJECT, TRASH]);
    await w.count.recount();

    const usage = await w.count.usage();

    expect(
      usage.places.map((place) => [place.kind, place.drive, place.readOnly, place.bytes]),
    ).toEqual([
      ['diffusion', 'C:', true, 500],
      ['lora', 'E:', false, 300],
      ['project', 'E:', false, 4_000],
      ['trash', 'E:', false, 70],
    ]);
    expect(
      usage.places.every((place) => place.measuredAt === NOW && place.state === 'counted'),
    ).toBe(true);
    expect(usage.kinds.find((one) => one.kind === 'diffusion')).toMatchObject({
      bytes: 0,
      readOnlyBytes: 500,
    });
    expect(usage.drives).toEqual([
      { drive: 'C:', totalBytes: 1_000_000, freeBytes: 400_000, onartBytes: 0, counting: false },
      {
        drive: 'E:',
        totalBytes: 2_000_000,
        freeBytes: 900_000,
        onartBytes: 4_370,
        counting: false,
      },
    ]);
    expect(usage.measuredAt).toBe(NOW);
    expect(w.bus.events.at(-1)).toMatchObject({ type: 'storage.changed' });
  });

  it('marks a folder whose walk passed its bound as counting with what was counted, and a folder that is not there as having no figure', async () => {
    const w = world([LORAS, PROJECT]);
    w.walker.set(LORAS.path, { bytes: 120, files: 3, complete: false });
    w.walker.set(PROJECT.path, undefined);

    await w.count.recount();
    const usage = await w.count.usage();

    expect(usage.places).toMatchObject([
      { kind: 'lora', state: 'counting', bytes: 120, files: 3 },
      { kind: 'project', state: 'missing', bytes: null, files: null },
    ]);
    expect(usage.kinds.find((one) => one.kind === 'lora')).toMatchObject({
      bytes: 120,
      counting: true,
    });
    expect(usage.counting).toBe(true);
  });

  it('keeps the last figure while a place is counted again, never counts a folder twice, and leaves a folder another place holds out of the walk', async () => {
    const w = world([PROJECT, TRASH, { ...TRASH, kind: 'cache', label: 'again' }]);
    await w.count.recount();
    const release = w.walker.hold();

    const again = w.count.recount(['project']);
    const during = (await w.count.usage()).places.find((place) => place.kind === 'project');
    release();
    await again;

    expect(during).toMatchObject({ state: 'counted', bytes: 4_000, measuredAt: NOW });
    expect(w.walker.walks.find((walk) => walk.folder === PROJECT.path)?.skip).toEqual([TRASH.path]);
    expect(
      (await w.count.usage()).places.filter((place) => place.path === TRASH.path),
    ).toHaveLength(1);
  });

  it('keeps at most one count waiting behind the one that runs, however many changes come during a long walk', async () => {
    const w = world([PROJECT]);
    const release = w.walker.hold();
    w.count.start();
    for (let burst = 0; burst < 5; burst += 1) {
      w.count.changed(['project']);
      w.timers.advance(STORAGE_SETTLE_MS);
    }

    release();
    await w.count.recount(['lora']);

    expect(w.walker.walks.filter((walk) => walk.folder === PROJECT.path)).toHaveLength(2);
  });

  it('lists the catalogs’ files that have a delete, hand-placed ones too, and no row of a read-only root', async () => {
    const mine = 'E:\\Models\\checkpoints';
    const files: ModelFileList = () =>
      Promise.resolve([
        modelFile(mine, 'a', 400),
        modelFile(mine, 'b', 300),
        modelFile(mine, 'c', 200, { owner: 'user' }),
        modelFile(DESKTOP.path, 'desktop', 500, { readOnly: true }),
      ]);
    const w = world([DESKTOP, CHECKPOINTS], { files });
    w.walker.set(CHECKPOINTS.path, { bytes: 900, files: 3, complete: true });

    await w.count.recount();
    const { items } = await w.count.usage();

    expect(items.map((item) => [item.label, item.owner, item.free?.via, item.lock])).toEqual([
      ['a', 'studio', 'model-file', undefined],
      ['b', 'studio', 'model-file', undefined],
      ['c', 'user', 'model-file', undefined],
    ]);
  });

  it('gives the rest of a model folder as one row nobody owns, and answers while the catalogs are still read', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const files: ModelFileList = async () => {
      await gate;
      return [modelFile(CHECKPOINTS.path, 'a', 400)];
    };
    const w = world([CHECKPOINTS], { files });
    w.walker.set(CHECKPOINTS.path, { bytes: 1_000, files: 3, complete: true });

    const running = w.count.recount();
    const during = await w.count.usage();
    release();
    await running;
    const after = await w.count.usage();

    expect(during.items).toEqual([]);
    expect(during.counting).toBe(true);
    expect(after.items.map((item) => [item.bytes, item.lock])).toEqual([
      [400, undefined],
      [600, 'no-owner'],
    ]);
  });

  it('marks an engine build by what the server judged: in force and being made carry a lock, an old one is freed by its key', async () => {
    const build = (name: string, state: 'in-use' | 'updating' | 'free'): PlaceSpec => ({
      kind: 'engine',
      label: name,
      path: `E:\\Engines\\${name}`,
      readOnly: false,
      owner: 'studio',
      build: { state },
    });
    const specs = [
      build('comfy', 'in-use'),
      build('comfy-v1', 'free'),
      build('comfy-v2.part', 'updating'),
    ];
    const w = world(specs);
    for (const spec of specs) {
      w.walker.set(spec.path, { bytes: 10, files: 1, complete: true });
    }

    await w.count.recount();
    const { items } = await w.count.usage();

    expect(items.map((item) => [item.label, item.lock, item.free?.via])).toEqual([
      ['comfy', 'in-use', undefined],
      ['comfy-v1', undefined, 'engine-build'],
      ['comfy-v2.part', 'updating', undefined],
    ]);
    expect(items[1]?.free).toEqual({ via: 'engine-build', key: items[1]?.key });
  });

  it('offers the wheels a stopped install keeps as a cache row with a delete, held while an install runs', async () => {
    const wheels = (state: 'free' | 'updating'): PlaceSpec => ({
      kind: 'cache',
      label: 'wheels',
      path: 'E:\\Engines\\comfy\\cache\\tmp\\wheels',
      readOnly: false,
      owner: 'studio',
      build: { state },
    });
    const free = world([wheels('free')]);
    free.walker.set(wheels('free').path, { bytes: 10, files: 1, complete: true });
    const held = world([wheels('updating')]);
    held.walker.set(wheels('updating').path, { bytes: 10, files: 1, complete: true });

    await free.count.recount();
    await held.count.recount();
    const [row] = (await free.count.usage()).items;
    const [lockedRow] = (await held.count.usage()).items;

    expect(row?.free).toEqual({ via: 'engine-cache', key: row?.key });
    expect(lockedRow?.lock).toBe('updating');
  });

  it('does not wait for a drive that stops answering: its last room stands', async () => {
    let answering = true;
    const drives: DriveProbe = {
      read: () =>
        answering
          ? Promise.resolve({ totalBytes: 2_000_000, freeBytes: 900_000 })
          : new Promise(() => undefined),
    };
    const w = world([LORAS], { drives });
    await w.count.recount();
    await w.count.usage();
    answering = false;

    const waiting = w.count.usage();
    w.timers.advance(STORAGE_ROOM_WAIT_MS);

    expect((await waiting).drives).toMatchObject([{ drive: 'E:', freeBytes: 900_000 }]);
  });
});
