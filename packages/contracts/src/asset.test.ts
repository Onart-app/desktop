import { describe, expect, it } from 'vitest';

import { MAX_CALL_BYTES, MAX_IMPORT_BYTES, packCalls } from './asset.ts';

/** A file of `size` bytes without allocating them. */
const fileOf = (name: string, size = 10): { name: string; size: number } => ({ name, size });

describe('packCalls', () => {
  it('puts at most 20 files in a call, in order', () => {
    const files = Array.from({ length: 45 }, (_, n) => fileOf(`${String(n)}.png`));
    const calls = packCalls(files);
    expect(calls.map((call) => call.length)).toEqual([20, 20, 5]);
    expect(calls.flat()).toEqual(files);
  });

  it('closes a call before it passes the call cap, never splits a file, and lets one largest file make a call', () => {
    const mib = 1024 * 1024;
    const files = [
      fileOf('a.png', 120 * mib),
      fileOf('b.png', 100 * mib),
      fileOf('c.png', 80 * mib),
      fileOf('d.png', MAX_IMPORT_BYTES),
    ];
    expect(MAX_CALL_BYTES).toBeGreaterThanOrEqual(MAX_IMPORT_BYTES);
    expect(packCalls(files).map((call) => call.map((file) => file.name))).toEqual([
      ['a.png'],
      ['b.png', 'c.png'],
      ['d.png'],
    ]);
  });

  it('makes no call for no files', () => {
    expect(packCalls([])).toEqual([]);
  });
});
