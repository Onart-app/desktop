import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { chainOf, workCell } from './chain.ts';

const id = (n: number) => `frm_${String(n).padStart(10, '0')}` as const;

/** A generation, a cutout of it, an upscale of the cutout to 4096. */
const root = frameFixture(id(1), { width: 1024, height: 1024 });
const cutout = frameFixture(id(2), { mode: 'cutout', parentId: id(1), width: 1024, height: 1024 });
const upscaled = frameFixture(id(3), {
  mode: 'upscale',
  parentId: id(2),
  width: 4096,
  height: 4096,
});
const rows = [root, cutout, upscaled];

describe('what was done to a frame', () => {
  it('lists the steps from the root to the shown version, an upscale as its sizes', () => {
    expect(chainOf(upscaled, rows).map((cell) => cell.value)).toEqual([
      w().common.noBackground,
      '1024 → 4096',
    ]);
    expect(chainOf(cutout, rows).map((cell) => cell.value)).toEqual([w().common.noBackground]);
  });

  it('says nothing for a frame nothing was done to, and ends at a base the card no longer holds', () => {
    expect(chainOf(root, rows)).toEqual([]);
    expect(chainOf(upscaled, [upscaled])).toEqual([]);
  });

  it('says both sides of a size in digits when the picture is no square', () => {
    const tall = frameFixture(id(4), {
      mode: 'upscale',
      parentId: id(1),
      width: 2048,
      height: 3072,
    });
    const base = frameFixture(id(1), { width: 1024, height: 1536 });
    expect(chainOf(tall, [base, tall])[0]?.value).toBe('1024×1536 → 2048×3072');
  });
});

describe('the step in work', () => {
  it('is an upscale with the size core settled, greyed as working; a job that is no procedure has none', () => {
    expect(workCell(root, { mode: 'upscale', size: { width: 2048, height: 2048 } })).toEqual(
      expect.objectContaining({ value: '1024 → 2048', working: true }),
    );
    expect(workCell(root, { mode: 'cutout' })?.value).toBe(w().common.noBackground);
    expect(workCell(root, { mode: 't2i' })).toBeUndefined();
  });
});
