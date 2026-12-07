import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { madeMaskUrl, rememberMask } from './mask-memory.ts';

import type { AssetId } from '@onart/contracts';

const asset = (n: number): AssetId => `ast_${String(n).padStart(10, '0')}`;
const png = new Blob(['x'], { type: 'image/png' });

let counter = 0;
const revoke = vi.fn();

beforeEach(() => {
  counter = 0;
  revoke.mockClear();
  vi.stubGlobal('URL', {
    createObjectURL: () => `blob:mask-${String((counter += 1))}`,
    revokeObjectURL: revoke,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the remembered areas', () => {
  it('gives the file back for an area this page painted and nothing for another', () => {
    rememberMask(asset(100), png);
    expect(madeMaskUrl(asset(100))).toMatch(/^blob:/);
    expect(madeMaskUrl(asset(101))).toBeUndefined();
  });

  it('keeps a few and lets the oldest go, revoking its URL', () => {
    for (let n = 200; n < 206; n += 1) {
      rememberMask(asset(n), png);
    }
    expect(madeMaskUrl(asset(200))).toBeUndefined();
    expect(madeMaskUrl(asset(205))).toBeDefined();
    expect(revoke).toHaveBeenCalled();
  });
});
