import { describe, expect, it } from 'vitest';

import { capGb, capMaxMb, capOfGb } from './caps-view.ts';

const CARD_MB = 24 * 1024;
const RAM_MB = 65_000; // not a whole number of steps: the slider ends on the last whole one

describe('the memory ceiling sliders', () => {
  it('stand at the PC’s whole amount by default and move in 128 MB steps', () => {
    expect(capGb('vram', null, CARD_MB)).toBe(24);
    expect(capMaxMb(RAM_MB)).toBe(64_896);
    expect(capOfGb('vram', 12.125, CARD_MB)).toBe(12_416);
    expect(capOfGb('vram', 12.06, CARD_MB)).toBe(12_288);
  });

  it('send nothing but the default at the slider’s end, and never go under the floor', () => {
    expect(capOfGb('vram', 24, CARD_MB)).toBeNull();
    expect(capOfGb('ram', capMaxMb(RAM_MB) / 1024, RAM_MB)).toBeNull();
    expect(capOfGb('vram', 0.5, CARD_MB)).toBe(2048);
    expect(capGb('ram', 1024, RAM_MB)).toBe(4);
  });
});
