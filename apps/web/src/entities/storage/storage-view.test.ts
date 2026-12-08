import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';

import {
  afterDownloads,
  filtersOf,
  freeableOf,
  headDrive,
  headOf,
  isTickable,
  largestOf,
  oldBytesOf,
  oldRowsOf,
  placeName,
  readOnlyOf,
  rowsOf,
  shareOf,
  sumBytes,
  tickedOf,
  wholeDrivesOf,
} from './storage-view.ts';

import type { StorageDrive, StorageItem, StorageUsage } from '@onart/contracts';

const GB = 1024 ** 3;

const drive = (patch: Partial<StorageDrive> = {}): StorageDrive => ({
  drive: 'E:',
  totalBytes: 100 * GB,
  freeBytes: 30 * GB,
  onartBytes: 70 * GB,
  counting: false,
  ...patch,
});

const item = (patch: Partial<StorageItem>): StorageItem => ({
  key: 'k',
  kind: 'diffusion',
  label: 'a',
  place: 'p',
  folder: 'f',
  drive: 'E:',
  path: 'E:\\a',
  bytes: 1,
  owner: 'studio',
  usedBy: [],
  free: { via: 'lora', name: 'a' },
  ...patch,
});

describe('what the downloads leave on the drive', () => {
  it('says short when free minus what they still need is under a tenth of the drive', () => {
    expect(afterDownloads(drive({ freeBytes: 16 * GB }), 10 * GB)).toEqual({
      left: 6 * GB,
      short: true,
    });
  });

  it('says not short while a tenth or more stays free', () => {
    expect(afterDownloads(drive(), 10 * GB)).toEqual({ left: 20 * GB, short: false });
  });

  it('says nothing for no downloads or a drive that does not answer', () => {
    expect(afterDownloads(drive(), 0)).toBeNull();
    expect(afterDownloads(drive({ freeBytes: null }), 5 * GB)).toBeNull();
  });
});

describe("the section's list", () => {
  it("lists a filter's rows from the largest", () => {
    const rows = rowsOf(
      [
        item({ key: 'a', bytes: 1 }),
        item({ key: 'b', bytes: 3 }),
        item({ key: 'c', kind: 'engine', bytes: 9 }),
      ],
      'models',
    );
    expect(rows.map((one) => one.key)).toEqual(['b', 'a']);
  });

  it('draws no filter with only «Усе» left and none for a group with no row', () => {
    expect(filtersOf([])).toEqual([]);
    expect(filtersOf([item({}), item({ kind: 'project' })])).toEqual(['all', 'models', 'project']);
  });

  it('ticks only a row with a delete and only on the PC', () => {
    expect(isTickable(item({}), true)).toBe(true);
    expect(isTickable(item({}), false)).toBe(false);
    const locked = item({ lock: 'in-use' });
    delete locked.free;
    expect(isTickable(locked, true)).toBe(false);
  });
});

describe("the section's head", () => {
  const usage = (patch: Partial<StorageUsage>): StorageUsage => ({
    measuredAt: null,
    counting: false,
    kinds: [],
    drives: [],
    places: [],
    items: [],
    ...patch,
  });

  it('counts while the studio has not answered or a first count runs', () => {
    expect(headOf(undefined)).toMatchObject({ counting: true, notCounted: false });
    expect(headOf(usage({ counting: true }))).toMatchObject({ counting: true, notCounted: false });
  });

  it('says it is not counted when no count ever ended and none runs', () => {
    expect(headOf(usage({}))).toMatchObject({ counting: false, notCounted: true });
  });

  it('draws the figure once a count has ended, even while a place is still walked', () => {
    const head = headOf(usage({ measuredAt: '2026-12-06T00:00:00.000Z', counting: true }));
    expect(head).toMatchObject({ counting: false, notCounted: false });
  });
});

describe('the whole disk as one bar', () => {
  const usageOf = (drives: StorageDrive[], places: StorageUsage['places'] = []): StorageUsage => ({
    measuredAt: '2026-12-06T00:00:00.000Z',
    counting: false,
    kinds: [],
    drives,
    places,
    items: [],
  });
  const readOnlyPlace = (driveName: string, bytes: number): StorageUsage['places'][number] => ({
    key: 'ro',
    kind: 'diffusion',
    label: 'ro',
    path: `${driveName}\\ro`,
    drive: driveName,
    readOnly: true,
    owner: 'studio',
    bytes,
    files: 1,
    state: 'counted',
    measuredAt: null,
  });

  it('parts a drive into Onart, other files and free, summing to its total', () => {
    const onart = Math.round(41.2 * GB);
    const [whole] = wholeDrivesOf(
      usageOf([drive({ totalBytes: 1000 * GB, freeBytes: 120 * GB, onartBytes: onart })]),
    );
    expect(whole).toMatchObject({ answered: true, onart, free: 120 * GB });
    expect(whole?.other).toBe(1000 * GB - 120 * GB - onart);
    expect((whole?.onart ?? 0) + (whole?.other ?? 0) + (whole?.free ?? 0)).toBe(1000 * GB);
  });

  it('counts the read-only places in Onart part and never lets a part pass the total or go below zero', () => {
    const [whole] = wholeDrivesOf(
      usageOf(
        [drive({ totalBytes: 100 * GB, freeBytes: 30 * GB, onartBytes: 50 * GB })],
        [readOnlyPlace('E:', 40 * GB)],
      ),
    );
    // the OS says 70 GB are used, Onart's 90 GB outrun it: the read-only part yields
    expect(whole).toMatchObject({ onart: 50 * GB, readOnly: 20 * GB, other: 0, free: 30 * GB });
    const shares = Object.values(whole?.shares ?? {});
    expect(shares.every((share) => share >= 0)).toBe(true);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
  });

  it('draws no bar for a drive with no total or free and keeps its Onart bytes', () => {
    const [noTotal, noFree] = wholeDrivesOf(
      usageOf([
        drive({ totalBytes: null }),
        drive({ drive: 'D:', freeBytes: null, onartBytes: 1 }),
      ]),
    );
    expect(noTotal).toMatchObject({ answered: false, onart: 70 * GB, free: 0 });
    expect(noFree).toMatchObject({ drive: 'D:', answered: false, onart: 1 });
  });

  it('keeps a drive still counting and stands the drive with most of Onart first', () => {
    const wholes = wholeDrivesOf(
      usageOf([
        drive({ drive: 'C:', onartBytes: 2 * GB }),
        drive({ drive: 'E:', onartBytes: 9 * GB, counting: true }),
        drive({ drive: 'F:', onartBytes: 0 }),
      ]),
    );
    expect(wholes.map((one) => one.drive)).toEqual(['E:', 'C:']);
    expect(wholes[0]?.counting).toBe(true);
  });
});

describe("the page's disk figures", () => {
  it('adds the ticked rows once and hands back the rows with their sum', () => {
    const items = [
      item({ key: 'a', bytes: 5 }),
      item({ key: 'b', bytes: 3 }),
      item({ key: 'c', bytes: 9 }),
    ];
    const ticked = tickedOf(items, new Set(['a', 'c', 'gone']));
    expect(ticked.items.map((one) => one.key)).toEqual(['a', 'c']);
    expect(ticked.bytes).toBe(14);
    expect(tickedOf(items, new Set()).bytes).toBe(0);
  });

  it("gives a row's share of the largest, never past the whole and never from nothing", () => {
    const rows = rowsOf([item({ key: 'a', bytes: 2 }), item({ key: 'b', bytes: 8 })], 'all');
    expect(largestOf(rows)).toBe(8);
    expect(shareOf(2, largestOf(rows))).toBe(0.25);
    expect(shareOf(8, largestOf(rows))).toBe(1);
    expect(shareOf(5, 0)).toBe(0);
    expect(largestOf([])).toBe(1);
  });

  it('sums anything that weighs, a transfer workspace and a delete result included', () => {
    expect(sumBytes([{ bytes: 100 }, { bytes: 50 }])).toBe(150);
    expect(sumBytes([])).toBe(0);
  });

  it("counts the read-only places' bytes, a place with no count as nothing", () => {
    const place = (bytes: number | null) =>
      ({ readOnly: true, bytes, key: String(bytes) }) as unknown as StorageUsage['places'][number];
    const group = readOnlyOf({ places: [place(4), place(null), place(6)] } as StorageUsage);
    expect(group.bytes).toBe(10);
  });
});

describe('what can be freed', () => {
  it('adds the engine builds with a delete to the trash rows, and leaves the build in use out', () => {
    const freeable = freeableOf([
      item({ kind: 'engine', bytes: 5, free: { via: 'engine-build', key: 'old' } }),
      item({ kind: 'engine', bytes: 7, free: undefined, lock: 'in-use' }),
      item({ kind: 'trash', bytes: 2, free: undefined, lock: 'trash' }),
    ]);
    expect(freeable).toMatchObject({ buildBytes: 5, trashBytes: 2, total: 7 });
  });

  it("counts the wheels a stopped install keeps with the builds, and ticks them with the builds' button", () => {
    const freeable = freeableOf([
      item({ kind: 'engine', key: 'old', bytes: 5, free: { via: 'engine-build', key: 'old' } }),
      item({ kind: 'cache', key: 'w', bytes: 3, free: { via: 'engine-cache', key: 'w' } }),
      item({ kind: 'cache', key: 'logs', bytes: 9, free: undefined, lock: 'self-cleaning' }),
    ]);
    expect(freeable).toMatchObject({ buildBytes: 5, cacheBytes: 3, trashBytes: 0, total: 8 });
    expect(oldRowsOf(freeable).map((one) => one.key)).toEqual(['old', 'w']);
    expect(oldBytesOf(freeable)).toBe(8);
  });

  it("names each of the studio's own cache folders in words and leaves any other name as it came", () => {
    const places = w().web.entities.storage.places;
    for (const name of ['wheels', 'cache', 'logs', 'backups'] as const) {
      expect(placeName('cache', name)).toBe(places[name]);
      expect(placeName('cache', name)).not.toBe(name);
    }
    expect(placeName('engine', 'cache')).toBe('cache');
    expect(placeName('cache', 'other')).toBe('other');
  });

  it('takes the drive that holds most of Onart as the head', () => {
    const usage = { drives: [drive({ drive: 'C:', onartBytes: 1 }), drive({ drive: 'E:' })] };
    expect(headDrive(usage as never)?.drive).toBe('E:');
  });
});
