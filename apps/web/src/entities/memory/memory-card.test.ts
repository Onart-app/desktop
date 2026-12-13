import { describe, expect, it } from 'vitest';

import { w } from '../../shared/i18n/index.ts';
import { fakeMemory } from '../../testing/fake-memory.ts';
import { CARD_TOP, memoryCardOf } from './memory-card.ts';

const words = () => w().web.entities.memory.card;

/** A card's GPU: 12 GB, 4980 MB used of which Onart holds 610, the programs as given. */
const gpuWith = (foreign: { pid: number; name: string; mb?: number }[]) => ({
  totalMb: 12_288,
  freeMb: 12_288 - 4980,
  utilizationPct: 3,
  onartMb: 610,
  othersMb: 4370,
  foreign,
  holders: [],
});

describe('the card of a VRAM ring', () => {
  it('keeps the measured totals in the bar when the counters list programs past the used total, each row its own figure', () => {
    const status = fakeMemory({
      gpu: gpuWith([
        { pid: 11, name: 'Figma.exe', mb: 5648 },
        { pid: 12, name: 'dwm.exe', mb: 2608 },
        { pid: 13, name: 'Discord.exe', mb: 1512 },
      ]),
    });
    const card = memoryCardOf('vram', status, false);
    expect(card?.bar.map((part) => part.kind)).toEqual(['onart', 'other', 'free']);
    // the bar is the card's used total less Onart's, never the programs' sum (9768 MB)
    expect(card?.bar.map((part) => Math.round(part.share * 12_288))).toEqual([610, 4370, 7308]);
    expect(card?.rows.map((row) => row.size)).toEqual(['5,5GB', '2,5GB', '1,5GB', '610MB']);
    expect(card?.rows.map((row) => row.name)).toEqual([
      'Figma.exe',
      'dwm.exe',
      'Discord.exe',
      'Onart',
    ]);
  });

  it('lists a program with no figure after those that have one, and shows no size for it', () => {
    const status = fakeMemory({
      gpu: gpuWith([
        { pid: 21, name: 'a.exe' },
        { pid: 22, name: 'b.exe', mb: 300 },
      ]),
    });
    const rows = memoryCardOf('vram', status, false)?.rows;
    expect(rows?.map((row) => [row.name, row.size])).toEqual([
      ['Onart', '610MB'],
      ['b.exe', '300MB'],
      ['a.exe', ''],
    ]);
  });

  it('has no card while the card gives no reading', () => {
    expect(memoryCardOf('vram', fakeMemory({ gpu: null }), false)).toBeNull();
  });
});

describe('the card of a RAM ring', () => {
  const others = Array.from({ length: 24 }, (_, i) => ({
    pid: 100 + i,
    name: 'chrome.exe',
    mb: 300 - i,
  }));
  const status = fakeMemory({
    ram: {
      totalMb: 65_536,
      freeMb: 42_000,
      onartMb: 2000,
      modelsMb: 0,
      othersMb: 21_536,
      unclaimedMb: 3000,
      oursFrom: 'processes',
      holders: [],
      processes: [
        { pid: 1, name: 'python.exe', mb: 1500 },
        { pid: 2, name: 'node.exe', mb: 500 },
      ],
      others: [
        ...others,
        ...['Figma', 'Code', 'Discord', 'Telegram', 'Topaz'].map((name, i) => ({
          pid: 200 + i,
          name: `${name}.exe`,
          mb: 2000 - i * 100,
        })),
      ],
    },
  });

  it('names the five biggest programs grouped by name, «Поза програмами» last, and counts every process', () => {
    const card = memoryCardOf('ram', status, false);
    expect(card?.rows).toHaveLength(CARD_TOP + 1);
    expect(card?.rows.map((row) => row.name).slice(0, CARD_TOP)).toEqual([
      'chrome.exe',
      'Figma.exe',
      'Code.exe',
      'Discord.exe',
      'Telegram.exe',
    ]);
    expect(card?.rows[0]?.meta).toBe(words().times(24));
    expect(card?.rows.at(-1)?.name).toBe(words().noProgram);
    expect(card?.count).toBe(31);
  });

  it('lists every process with its PID when all are asked for', () => {
    const card = memoryCardOf('ram', status, true);
    expect(card?.rows).toHaveLength(31 + 1);
    expect(card?.rows.find((row) => row.name === 'python.exe')).toMatchObject({
      whose: 'onart',
      meta: words().pid(1),
    });
  });
});
