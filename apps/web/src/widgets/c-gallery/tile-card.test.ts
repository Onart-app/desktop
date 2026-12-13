import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { frameFixture } from '../../testing/fixtures.ts';
import { clockTime, turnTime } from './group-labels.ts';
import { tileCard } from './tile-card.ts';

const id = (n: number) => `frm_${String(n).padStart(10, '0')}` as const;
const NAMES = { model: 'Qwen-Image 2.1', profile: 'Стандарт' };

const root = frameFixture(id(1), {
  width: 1024,
  height: 1024,
  createdAt: '2026-10-17T12:00:00.000Z',
});
const cutout = frameFixture(id(2), { mode: 'cutout', parentId: id(1), width: 1024, height: 1024 });
const upscaled = frameFixture(id(3), {
  mode: 'upscale',
  parentId: id(2),
  width: 4096,
  height: 4096,
});

describe('the card of a finished tile', () => {
  it('gives the cells «Без фону» and «1024 → 4096» in that order for a cutout then an upscale', () => {
    const card = tileCard(upscaled, NAMES, false, { rows: [root, cutout, upscaled], models: [] });
    expect(card.chain.map((cell) => cell.value)).toEqual([w().common.noBackground, '1024 → 4096']);
  });

  it('puts the step in work last, and has none for a frame nothing was done to', () => {
    const work = {
      procedure: { mode: 'upscale', size: { width: 2048, height: 2048 } },
    } as Parameters<typeof tileCard>[3]['work'];
    const card = tileCard(root, NAMES, false, { rows: [root], models: [], work });
    expect(card.chain).toEqual([expect.objectContaining({ value: '1024 → 2048', working: true })]);
    expect(tileCard(root, NAMES, false, { rows: [root], models: [] }).chain).toEqual([]);
  });

  it('dates the shown picture by its time alone today and by the day and the time on another day', () => {
    const today = new Date(2026, 9, 17, 18, 0);
    const another = new Date(2026, 9, 20, 18, 0);
    const at = (now: Date) => tileCard(root, NAMES, false, { rows: [root], models: [], now }).date;
    expect(at(today)).toBe(clockTime(root.createdAt));
    expect(at(another)).toBe(turnTime(root.createdAt, another));
    expect(at(another)).not.toBe(clockTime(root.createdAt));
  });
});
