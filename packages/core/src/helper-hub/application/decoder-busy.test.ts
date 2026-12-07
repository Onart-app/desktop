import { describe, expect, it } from 'vitest';

import { HELPER_KIND_TABLE } from '../domain/kinds.ts';
import { decoderKeysInUse } from './decoder-busy.ts';

const FOLDER = HELPER_KIND_TABLE['preview-decoder'].folder;

/** An inventory file of the helper kind at `<folder>/<name>`. */
const file = (name: string, folder = FOLDER) => ({
  key: `${folder}/${name}`,
  kind: 'helper' as const,
  root: 'E:/Models',
  path: `${folder}/${name}`,
  name,
  bytes: 1,
  sha256: undefined,
  ownership: 'ours' as const,
});

const PART = {
  files: [
    file('taesdxl_decoder.pth'),
    file('taesdxl_decoder_v2.pth'),
    file('taef1_decoder.pth'),
    file('4x_mine.pth', 'upscale_models'),
  ],
};

describe('decoderKeysInUse', () => {
  it('holds the decoder files that serve the name of a previewing model’s decoder, and no other file', () => {
    expect(decoderKeysInUse(PART, [{ name: 'taesdxl_decoder' }])).toEqual([
      `${FOLDER}/taesdxl_decoder.pth`,
      `${FOLDER}/taesdxl_decoder_v2.pth`,
    ]);
  });

  it('holds every decoder file for a model whose decoder is not known yet, never a file of another kind', () => {
    expect(decoderKeysInUse(PART, [undefined])).toEqual([
      `${FOLDER}/taesdxl_decoder.pth`,
      `${FOLDER}/taesdxl_decoder_v2.pth`,
      `${FOLDER}/taef1_decoder.pth`,
    ]);
  });

  it('holds nothing for a model with no decoder, or while no job previews', () => {
    expect(decoderKeysInUse(PART, [{ name: null }])).toEqual([]);
    expect(decoderKeysInUse(PART, [])).toEqual([]);
  });
});
