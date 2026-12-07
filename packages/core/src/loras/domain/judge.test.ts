import { ManifestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import {
  FAKE_LORAS,
  emptyHeader,
  flux2LikeHeader,
  indexRange,
  kohyaQwenLikeHeader,
  krea2LikeHeader,
  qwenLikeHeader,
  safetensorsHeader,
} from '../testing/index.ts';
import { parseLoraHeader } from './header.ts';
import { GENERIC_LORA_KEYS, deriveLoraMatch } from '../../template-catalog/index.ts';
import { judgeLora } from './judge.ts';

import type { HeaderRead } from './judge.ts';
import type { Manifest } from '@onart/contracts';

const manifestWith = (loras: unknown): Manifest =>
  ManifestSchema.parse({
    id: 'fake-model',
    version: '1.0.0',
    label: 'Fake model',
    engine: 'fake',
    license: { name: 'test', commercial: 'yes' },
    modes: { t2i: {} },
    features: { negative: false, transparent: false, seed: true },
    defaults: { steps: 10, cfg: 1 },
    profiles: {
      sketch: { longSide: 256 },
      standard: { longSide: 512 },
      detail: { longSide: 1024 },
    },
    ...(loras === undefined ? {} : { loras }),
  });

const MODEL = manifestWith(FAKE_LORAS);

const read = (raw: Record<string, unknown>): HeaderRead => {
  const header = parseLoraHeader(raw);
  if (header === undefined) {
    throw new Error('fixture has no tensors');
  }
  return { header };
};

describe('judgeLora: files told apart by keys and shapes', () => {
  it('accepts the architecture it was written for, under every trainer naming', () => {
    for (const prefix of ['diffusion_model.', 'transformer.', '']) {
      expect(judgeLora(read(qwenLikeHeader({ prefix })), MODEL)).toEqual({
        compatibility: 'compatible',
      });
    }
    expect(judgeLora(read(kohyaQwenLikeHeader()), MODEL).compatibility).toBe('compatible');
  });

  it('accepts the forms the engine loads besides the plain prefixes: PEFT, diffusers unet, OneTrainer', () => {
    for (const prefix of ['base_model.model.', 'unet.base_model.model.', 'unet.']) {
      expect(judgeLora(read(qwenLikeHeader({ prefix })), MODEL).compatibility).toBe('compatible');
    }
    const onetrainer = Object.fromEntries(
      Object.entries(kohyaQwenLikeHeader()).map(([key, value]) => [
        key.replace('lora_unet_', 'lora_transformer_'),
        value,
      ]),
    );
    expect(judgeLora(read(onetrainer), MODEL).compatibility).toBe('compatible');
  });

  it('accepts a LoRA that trains only some blocks, reading its size from any of them', () => {
    expect(judgeLora(read(qwenLikeHeader({ only: [3, 4, 5] })), MODEL).compatibility).toBe(
      'compatible',
    );
    expect(judgeLora(read(qwenLikeHeader({ only: [0, 7, 31] })), MODEL).compatibility).toBe(
      'compatible',
    );
  });

  it('refuses the same key names built for 60 blocks and an input size of 3072', () => {
    const older = judgeLora(read(qwenLikeHeader({ blocks: 60, inDim: 3072 })), MODEL);
    const narrow = judgeLora(read(qwenLikeHeader({ blocks: 32, inDim: 3072 })), MODEL);

    expect(older).toEqual({
      compatibility: 'incompatible',
      reason: 'Made for a model with 60 blocks; Fake model has 32',
    });
    expect(narrow).toEqual({
      compatibility: 'incompatible',
      reason: 'Its input size is 3072; Fake model needs 4096',
    });
  });

  it('refuses a Krea 2 file by its to_gate and text_fusion tensors', () => {
    const verdict = judgeLora(read(krea2LikeHeader()), MODEL);

    expect(verdict.compatibility).toBe('incompatible');
    expect(verdict.reason).toMatch(
      /^Looks made for another model \(tensor .*(to_gate|text_fusion)/,
    );
  });

  it('refuses a FLUX.2 file by its single blocks', () => {
    const verdict = judgeLora(read(flux2LikeHeader()), MODEL);

    expect(verdict.compatibility).toBe('incompatible');
    expect(verdict.reason).toContain('single_blocks');
  });

  it('refuses a file whose tensors share nothing with the model', () => {
    const verdict = judgeLora(
      read({ 'lora_unet_input_blocks_1.lora_down.weight': { shape: [4, 8] } }),
      MODEL,
    );

    expect(verdict).toEqual({
      compatibility: 'incompatible',
      reason: "Its tensors are not named like Fake model's",
    });
  });

  it('uses header metadata only as a tiebreaker, and only to accept', () => {
    // Tensor names fit, but no lora_A / lora_down tensor exists to read the size from.
    const noProbe = (metadata: Record<string, string>) =>
      read({
        __metadata__: metadata,
        'transformer_blocks.5.attn.to_q.lora_B.weight': { shape: [4096, 32] },
        'transformer_blocks.5.img_mlp.net.0.proj.lora_B.weight': { shape: [12_288, 32] },
      });

    expect(judgeLora(noProbe({ ss_base_model_version: 'fake_base_2' }), MODEL).compatibility).toBe(
      'compatible',
    );
    expect(judgeLora(noProbe({ base_model: 'fake/base-model-2' }), MODEL).compatibility).toBe(
      'compatible',
    );
    expect(judgeLora(noProbe({ ss_base_model_version: 'sdxl' }), MODEL)).toEqual({
      compatibility: 'unknown',
      reason: 'Cannot confirm it fits Fake model (no tensor to read its size from)',
    });
    // Metadata cannot rescue a file the tensors rule out.
    expect(
      judgeLora(
        read(
          qwenLikeHeader({
            blocks: 60,
            inDim: 3072,
            metadata: { base_model: 'fake/base-model-2' },
          }),
        ),
        MODEL,
      ).compatibility,
    ).toBe('incompatible');
  });

  it('says unknown for an unreadable file and incompatible for a model that takes no LoRAs', () => {
    expect(judgeLora({ error: 'Not a safetensors file' }, MODEL)).toEqual({
      compatibility: 'unknown',
      reason: 'Not a safetensors file',
    });
    expect(judgeLora(read(qwenLikeHeader()), manifestWith(undefined))).toEqual({
      compatibility: 'incompatible',
      reason: 'Fake model takes no LoRAs',
    });
  });

  it('accepts a match with keys only', () => {
    const loose = manifestWith({
      max: 1,
      strength: { min: 0, max: 1, step: 0.1, default: 1 },
      match: { keys: ['^transformer_blocks\\.\\d+\\.attn\\.to_q\\.'] },
    });

    expect(judgeLora(read(krea2LikeHeader()), loose).compatibility).toBe('compatible');
  });

  it('says unknown, never compatible, for a LoRA a generic match only recognises as one', () => {
    const generic = manifestWith({
      max: 4,
      strength: { min: -2, max: 2, step: 0.05, default: 1 },
      match: { generic: true, keys: GENERIC_LORA_KEYS },
    });

    expect(judgeLora(read(qwenLikeHeader()), generic).compatibility).toBe('unknown');
    expect(judgeLora(read(kohyaQwenLikeHeader()), generic).compatibility).toBe('unknown');
    expect(
      judgeLora(read({ 'model.weight': { dtype: 'F16', shape: [4, 4] } }), generic),
    ).toMatchObject({
      compatibility: 'incompatible',
    });
    // every naming the engine loads: a generic match refuses none of them
    for (const [down, up] of [
      ['a.to_q_lora.down.weight', 'a.to_q_lora.up.weight'],
      ['a.lora.down.weight', 'a.lora.up.weight'],
      ['a.lora_linear_layer.down.weight', 'a.lora_linear_layer.up.weight'],
      ['a.lora_A.default.weight', 'a.lora_B.default.weight'],
      ['a.proj_lora1.down.weight', 'a.proj_lora1.up.weight'],
      ['a.hada_w1_a', 'a.hada_w2_a'],
      ['a.lokr_w1', 'a.lokr_w2'],
      ['a.lokr_w1_a', 'a.lokr_w2_a'],
    ] as const) {
      const tensor = { dtype: 'F16', shape: [4, 4] };
      expect(judgeLora(read({ [down]: tensor, [up]: tensor }), generic).compatibility).toBe(
        'unknown',
      );
    }
  });
});

describe('parseLoraHeader', () => {
  it('keeps string metadata, normalises and sorts keys, skips what is not a tensor', () => {
    const header = parseLoraHeader({
      __metadata__: { a: '1', b: 2 },
      'diffusion_model.z.lora_A.weight': { dtype: 'F32', shape: [4, 8] },
      'lora_unet_a_b.lora_down.weight': { shape: [4, 8] },
      junk: 'nope',
      badShape: { shape: [1.5] },
    });

    expect(header).toEqual({
      metadata: { a: '1' },
      tensors: [
        { key: 'a.b.lora_down.weight', shape: [4, 8] },
        { key: 'z.lora_A.weight', shape: [4, 8] },
      ],
    });
  });

  it('gives undefined for a non-object or a header with no tensor', () => {
    expect(parseLoraHeader([])).toBeUndefined();
    expect(parseLoraHeader('x')).toBeUndefined();
    expect(parseLoraHeader(emptyHeader({ a: 'b' }))).toBeUndefined();
  });
});

describe('judgeLora: a block read from the model’s own file only refines unknown into compatible', () => {
  /** The diffusion file of a Qwen-like model: 32 blocks, 4096 wide, under a checkpoint's prefix. */
  const diffusionFile = (): Record<string, unknown> =>
    safetensorsHeader(
      indexRange(32).flatMap((index) => [
        [
          `model.diffusion_model.transformer_blocks.${String(index)}.attn.to_q.weight`,
          [4096, 4096],
        ],
        [
          `model.diffusion_model.transformer_blocks.${String(index)}.img_mlp.net.0.proj.weight`,
          [12_288, 4096],
        ],
      ]),
    );
  const derived = (): Manifest => {
    const match = deriveLoraMatch(diffusionFile());
    return manifestWith({ ...FAKE_LORAS, match });
  };

  it('reads a LoRA whose keys, blocks and width match as compatible, under every trainer naming', () => {
    expect(deriveLoraMatch(diffusionFile())).toMatchObject({ derived: true, blocks: 32 });
    expect(judgeLora(read(qwenLikeHeader()), derived()).compatibility).toBe('compatible');
    expect(
      judgeLora(read(qwenLikeHeader({ prefix: 'transformer.' })), derived()).compatibility,
    ).toBe('compatible');
    expect(judgeLora(read(kohyaQwenLikeHeader()), derived()).compatibility).toBe('compatible');
  });

  it('leaves what does not match unknown, never incompatible', () => {
    for (const other of [
      krea2LikeHeader(),
      flux2LikeHeader(),
      qwenLikeHeader({ blocks: 60, inDim: 3072 }),
      qwenLikeHeader({ inDim: 3072 }),
      { 'model.weight': { dtype: 'F16', shape: [4, 4] } },
    ]) {
      expect(judgeLora(read(other), derived()).compatibility).toBe('unknown');
    }
  });

  it('derives nothing from a header with no run of blocks', () => {
    expect(deriveLoraMatch(safetensorsHeader([['proj.weight', [4, 4]]]))).toBeUndefined();
  });
});
