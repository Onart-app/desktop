import { describe, expect, it } from 'vitest';

import { formatStrength, LORA_STRENGTH, nudgeStrength, parseStrength, syncLoras } from './loras.ts';

describe('syncLoras', () => {
  it('keeps the strength of the LoRAs that stay and starts new ones at the default', () => {
    const current = [
      { name: 'a', strength: 0.5 },
      { name: 'b', strength: 0.8 },
    ];
    expect(syncLoras(current, ['b', 'c'])).toEqual([
      { name: 'b', strength: 0.8 },
      { name: 'c', strength: LORA_STRENGTH.start },
    ]);
    expect(syncLoras(current, [])).toEqual([]);
  });
});

describe('nudgeStrength', () => {
  it('moves by the step without float dust and stops at the range', () => {
    expect(nudgeStrength(0.7, 1)).toBe(0.75);
    expect(nudgeStrength(0.1, -3)).toBe(-0.05);
    expect(nudgeStrength(1.98, 5)).toBe(2);
    expect(nudgeStrength(-1.99, -5)).toBe(-2);
  });

  it('moves a typed value off the grid by the step, without snapping it back', () => {
    expect(nudgeStrength(0.77, 1)).toBe(0.82);
    expect(nudgeStrength(0.77, -1)).toBe(0.72);
  });
});

describe('formatStrength', () => {
  it('uses a decimal comma and always two decimals, so the chip keeps its width', () => {
    expect(formatStrength(0.75)).toBe('0,75');
    expect(formatStrength(1)).toBe('1,00');
    expect(formatStrength(0.5)).toBe('0,50');
    expect(formatStrength(-0.05)).toBe('\u22120,05');
    expect(formatStrength(-0.001)).toBe('0,00');
    expect(formatStrength(1.05)).toHaveLength(formatStrength(1).length);
  });
});

describe('parseStrength', () => {
  it('reads a decimal comma or point and keeps what was typed at 0.01 precision', () => {
    expect(parseStrength('0,75')).toBe(0.75);
    expect(parseStrength(' 1.05 ')).toBe(1.05);
    expect(parseStrength('0,77')).toBe(0.77);
    expect(parseStrength('0,774')).toBe(0.77);
    expect(parseStrength('1')).toBe(1);
    expect(parseStrength('-0,5')).toBe(-0.5);
    expect(parseStrength('\u22120,05')).toBe(-0.05);
    expect(parseStrength(formatStrength(-0.5))).toBe(-0.5);
    expect(parseStrength('.5')).toBe(0.5);
    expect(parseStrength('0')).toBe(0);
  });

  it('keeps the value inside the range', () => {
    expect(parseStrength('7')).toBe(2);
    expect(parseStrength('-9')).toBe(-2);
  });

  it('answers null for what is not a number', () => {
    for (const text of ['', ' ', 'a', '1,2,3', '1e3', '--1', ',']) {
      expect(parseStrength(text)).toBeNull();
    }
  });
});
