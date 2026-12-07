import { describe, expect, it } from 'vitest';

import { makeFakeDiskProbe } from '../testing/index.ts';
import { makeReadDisks } from './read-disks.ts';

const GB = 1024 ** 3;

describe('makeReadDisks', () => {
  it('reads one entry per drive and warns on the low one', async () => {
    const read = makeReadDisks({
      probe: makeFakeDiskProbe({
        'E:': { freeBytes: 111 * GB, totalBytes: 500 * GB },
        'D:': { freeBytes: 4 * GB, totalBytes: 500 * GB },
      }),
      roots: () => [
        { label: 'data', path: 'E:\\MyStudio\\data' },
        { label: 'fern', path: 'D:\\out' },
      ],
      onError: () => undefined,
    });

    expect(await read()).toEqual([
      { drive: 'E:', holds: ['data'], freeMb: 113_664, totalMb: 512_000, low: false },
      { drive: 'D:', holds: ['fern'], freeMb: 4096, totalMb: 512_000, low: true },
    ]);
  });

  it('leaves out a drive it cannot read and tells onError', async () => {
    const failed: string[] = [];
    const read = makeReadDisks({
      probe: makeFakeDiskProbe({ 'E:': { freeBytes: 10 * GB, totalBytes: 20 * GB } }),
      roots: () => [
        { label: 'data', path: 'E:\\data' },
        { label: 'gone', path: 'Z:\\out' },
      ],
      onError: (drive) => failed.push(drive),
    });

    expect((await read()).map((disk) => disk.drive)).toEqual(['E:']);
    expect(failed).toEqual(['Z:']);
  });
});
