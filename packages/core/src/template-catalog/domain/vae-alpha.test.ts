import { describe, expect, it } from 'vitest';

import { writesAlpha } from './vae-alpha.ts';

const tensor = (...shape: number[]) => ({ dtype: 'BF16', shape });

describe('writesAlpha', () => {
  it('reads four channels off the decoder head, the layout of Qwen-Image 2.1', () => {
    expect(
      writesAlpha({
        'decoder.head.2.weight': tensor(4, 144, 1, 3, 3),
        'encoder.conv1.weight': tensor(96, 4, 1, 3, 3),
      }),
    ).toBe(true);
  });

  it('reads four channels off the encoder alone, the layout an RGBA community VAE may have', () => {
    expect(writesAlpha({ 'encoder.conv1.weight': tensor(96, 4, 3, 3, 3) })).toBe(true);
  });

  it('reads a VAE inside a whole checkpoint', () => {
    expect(writesAlpha({ 'first_stage_model.decoder.head.2.weight': tensor(4, 96, 3, 3, 3) })).toBe(
      true,
    );
  });

  it('says no to an RGB VAE, to a patchified one with more channels, and to a file with no such tensor', () => {
    expect(writesAlpha({ 'decoder.head.2.weight': tensor(3, 96, 3, 3, 3) })).toBe(false);
    expect(writesAlpha({ 'decoder.head.2.weight': tensor(12, 256, 3, 3, 3) })).toBe(false);
    expect(writesAlpha({ 'decoder.conv_out.weight': tensor(3, 128, 3, 3) })).toBe(false);
    expect(writesAlpha('not a header')).toBe(false);
  });
});
