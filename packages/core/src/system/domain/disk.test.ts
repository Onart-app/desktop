import { DiskStatusSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { groupByDrive, LOW_DISK_BYTES, toDiskStatus } from './disk.ts';

const GB = 1024 ** 3;

describe('groupByDrive', () => {
  it('groups roots by drive letter, upper-cased, and lists each label once', () => {
    const groups = groupByDrive([
      { label: 'data', path: 'e:\\MyStudio\\data' },
      { label: 'sandbox', path: 'E:\\MyStudio\\data\\projects\\sandbox' },
      { label: 'fern', path: 'D:\\out' },
      { label: 'fern', path: 'D:\\out\\more' },
    ]);

    expect(groups).toEqual([
      { drive: 'E:', holds: ['data', 'sandbox'], probePath: 'e:\\MyStudio\\data' },
      { drive: 'D:', holds: ['fern'], probePath: 'D:\\out' },
    ]);
  });

  it('ignores a path without a drive letter', () => {
    expect(groupByDrive([{ label: 'unc', path: '\\\\server\\share' }])).toEqual([]);
  });
});

describe('toDiskStatus', () => {
  const group = { drive: 'E:', holds: ['data'], probePath: 'E:\\' };

  it('reports whole megabytes and flags a drive under 5 GB as low, exactly 5 GB as fine', () => {
    const low = toDiskStatus(group, { freeBytes: 5 * GB - 1, totalBytes: 100 * GB });
    const fine = toDiskStatus(group, { freeBytes: LOW_DISK_BYTES, totalBytes: 100 * GB });

    expect(low).toMatchObject({ drive: 'E:', freeMb: 5119, totalMb: 102_400, low: true });
    expect(fine).toMatchObject({ freeMb: 5120, low: false });
    expect(DiskStatusSchema.parse(low)).toEqual(low);
  });
});
