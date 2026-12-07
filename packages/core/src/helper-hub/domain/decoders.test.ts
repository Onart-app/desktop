import { servesName } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { previewDecoderOf } from './decoders.ts';

import type { DecoderFactsRead } from './decoders.ts';
import type { Manifest } from '@onart/contracts';

const URL = 'https://huggingface.co/o/r/resolve/0123456789abcdef0123456789abcdef01234567';
const variant = (file: string) => ({ id: 'v', url: `${URL}/${file}` });

/** A manifest with the weights of a diffusion role and a text encoder, and an optional hint. */
const manifest = (hint?: string): Manifest =>
  ({
    sources: {
      diffusion: {
        variants: [variant('flux1-dev.safetensors'), variant('flux1-dev-fp8.safetensors')],
      },
      textEncoder: { variants: [variant('t5.safetensors')] },
    },
    ...(hint === undefined ? {} : { catalog: { previewDecoder: hint } }),
  }) as unknown as Manifest;

/** What the engine reported, by weight file. */
const learned = (file: string, decoder: string | null): DecoderFactsRead => ({
  of: (asked) => (asked === file ? { decoder, rgb: decoder !== null, factor: 8 } : undefined),
});
const NOTHING: DecoderFactsRead = { of: () => undefined };

describe('which file serves which decoder name', () => {
  it('serves a name by the engine’s own rule: the path starts with it, case and all', () => {
    expect(servesName('taesdxl_decoder.pth', 'taesdxl_decoder')).toBe(true);
    expect(servesName('taesdxl_decoder_v2.pth', 'taesdxl_decoder')).toBe(true);
    expect(servesName('lighttaew2_1.safetensors', 'lighttaew2_1')).toBe(true);
    expect(servesName('taeqi2_1_tinier_decoder.pth', 'taeqi2_1_decoder')).toBe(false);
    expect(servesName('taesd_decoder.pth', 'taesdxl_decoder')).toBe(false);
    expect(servesName('Taesdxl_decoder.pth', 'taesdxl_decoder')).toBe(false);
    expect(servesName('vae/taesdxl_decoder.pth', 'taesdxl_decoder')).toBe(false);
  });
});

describe('which decoder a model needs', () => {
  it('is the engine’s report for a weight file of the model, over the hint, which is over nothing', () => {
    // a fact learned from any variant answers for the model
    const facts = learned('flux1-dev-fp8.safetensors', 'taef1_decoder');
    expect(previewDecoderOf(manifest('taesdxl_decoder'), facts)).toEqual({
      name: 'taef1_decoder',
      rgb: true,
      from: 'engine',
    });
    expect(previewDecoderOf(manifest('taesdxl_decoder'), NOTHING)).toEqual({
      name: 'taesdxl_decoder',
      from: 'hint',
    });
    expect(previewDecoderOf(manifest(), NOTHING)).toBeUndefined();
  });

  it('knows a model with no decoder: the engine’s null is an answer, not an unknown', () => {
    const facts = learned('flux1-dev.safetensors', null);
    expect(previewDecoderOf(manifest('taef1_decoder'), facts)).toMatchObject({
      name: null,
      from: 'engine',
    });
  });
});
