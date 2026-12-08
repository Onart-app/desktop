import { describe, expect, it } from 'vitest';

import { memoryShare } from '../../../entities/memory/index.ts';
import { setLanguage } from '../../../shared/i18n/index.ts';
import {
  loadFigure,
  memoryFigures,
  memoryFiguresOf,
  memoryPairText,
  usedPercent,
} from './memory-labels.ts';

describe('memory figures', () => {
  it('splits a memory into the moving figure and the total, no width reserved', () => {
    expect(memoryFigures(6144, 12288)).toEqual({ used: '6,0', total: '12' });
    expect(memoryFigures(41_472, 65_536)).toEqual({ used: '40,5', total: '64' });
    expect(memoryFigures(0, 131_072)).toEqual({ used: '0,0', total: '128' });
    expect(memoryFigures(-5000, 12288).used).toBe('0,0');
    // used = total - free, for the VRAM and the RAM alike
    expect(memoryFiguresOf({ totalMb: 65_536, freeMb: 20_480 })).toEqual({
      used: '44,0',
      total: '64',
    });
  });

  it('writes a load as whole percent digits, and null when it cannot be read', () => {
    expect(loadFigure(23)).toBe('23');
    expect(loadFigure(0)).toBe('0');
    expect(loadFigure(6.6)).toBe('7');
    expect(loadFigure(null)).toBeNull();
    expect(loadFigure(undefined)).toBeNull();
  });
});

describe('usedPercent', () => {
  it('is the share of the memory in use, whole and kept inside 0 to 100; null for a memory that cannot be read', () => {
    expect(usedPercent({ totalMb: 65_536, freeMb: 20_480 })).toBe(68);
    expect(usedPercent({ totalMb: 1000, freeMb: 1200 })).toBe(0);
    expect(usedPercent({ totalMb: 1000, freeMb: -50 })).toBe(100);
    expect(usedPercent({ totalMb: 0, freeMb: 0 })).toBeNull();
    expect(usedPercent(null)).toBeNull();
  });

  it('is the share the ring draws: the bar and the ring read one percent', () => {
    const ram = { totalMb: 65_536, freeMb: 20_480 };
    expect(memoryShare(ram, 10_000)?.usedPercent).toBe(usedPercent(ram));
  });
});

describe('memory figures in English', () => {
  it('writes the moving figure with the English decimal point, and puts Ukrainian back', async () => {
    await setLanguage('en', ['en-US']);
    try {
      expect(memoryFigures(41_472, 65_536)).toEqual({ used: '40.5', total: '64' });
      expect(memoryFigures(-5000, 12288).used).toBe('0.0');
      expect(memoryPairText(memoryFigures(20_787, 65_536))).toBe('20.3 / 64GB');
    } finally {
      await setLanguage('uk', ['uk-UA']);
    }
  });
});
