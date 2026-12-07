import { describe, expect, it } from 'vitest';

import { memoryCapArgs } from './memory-cap-args.ts';

const WHOLE = { ramMb: null, vramMb: null } as const;
const PC = { ramMb: 65_536, vramMb: 24_576 } as const;

describe('the engine flags for the studio memory ceilings', () => {
  it('adds none while both memories stand at the PC’s whole amount', () => {
    expect(memoryCapArgs(WHOLE, PC)).toEqual([]);
  });

  it('reserves the rest of an AMD card too, from the total the engine reads for it', () => {
    expect(
      memoryCapArgs({ ramMb: null, vramMb: 12_272 }, { ramMb: 65_536, vramMb: 24_560 }),
    ).toEqual(['--reserve-vram', '12']);
  });

  it('reserves the rest of the card when the VRAM ceiling is below it', () => {
    expect(memoryCapArgs({ ramMb: null, vramMb: 12_288 }, PC)).toEqual(['--reserve-vram', '12']);
    expect(memoryCapArgs({ ramMb: null, vramMb: 20_480 + 128 }, PC)).toEqual([
      '--reserve-vram',
      '3.88',
    ]);
  });

  it('never reserves less than the engine’s own default reserve', () => {
    expect(memoryCapArgs({ ramMb: null, vramMb: 24_576 - 128 }, PC, 'win32')).toEqual([
      '--reserve-vram',
      '0.68',
    ]);
    expect(memoryCapArgs({ ramMb: null, vramMb: 24_576 - 128 }, PC, 'linux')).toEqual([
      '--reserve-vram',
      '0.39',
    ]);
  });

  it('keeps the engine’s RAM cache within the RAM ceiling', () => {
    expect(memoryCapArgs({ ramMb: 16_384, vramMb: null }, PC)).toEqual(['--cache-ram', '48']);
  });

  it('never lowers the engine’s own cache headroom', () => {
    expect(memoryCapArgs({ ramMb: 65_536 - 1024, vramMb: null }, PC)).toEqual([
      '--cache-ram',
      '6.4',
    ]);
  });

  it('adds nothing for a ceiling at or above the PC, or for a total it does not know', () => {
    expect(memoryCapArgs({ ramMb: 65_536, vramMb: 30_000 }, PC)).toEqual([]);
    expect(memoryCapArgs({ ramMb: 8192, vramMb: 8192 }, { ramMb: null, vramMb: null })).toEqual([]);
  });
});
