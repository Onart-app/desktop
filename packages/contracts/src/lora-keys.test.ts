import { describe, expect, it } from 'vitest';

import { qwenImage21Manifest } from './fixtures/qwen-image-2-1.ts';
import { normalizeLoraKey } from './lora-keys.ts';
import { ManifestSchema } from './manifest.ts';

describe('normalizeLoraKey', () => {
  it.each([
    // bare (DiffSynth / ModelScope)
    [
      'transformer_blocks.0.attn.to_q.lora_A.default.weight',
      'transformer_blocks.0.attn.to_q.lora_A.default.weight',
    ],
    // ComfyUI-native / ai-toolkit
    [
      'diffusion_model.transformer_blocks.31.img_mlp.net.0.proj.lora_A.weight',
      'transformer_blocks.31.img_mlp.net.0.proj.lora_A.weight',
    ],
    // diffusers: only the outer prefix goes
    [
      'transformer.transformer_blocks.2.attn.to_out.0.lora.down.weight',
      'transformer_blocks.2.attn.to_out.0.lora.down.weight',
    ],
    // kohya
    [
      'lora_unet_transformer_blocks_0_attn_to_q.lora_down.weight',
      'transformer_blocks.0.attn.to_q.lora_down.weight',
    ],
    // SimpleTuner LyCORIS
    [
      'unet.base_model.model.transformer_blocks.0.attn.to_q.lora_A.weight',
      'transformer_blocks.0.attn.to_q.lora_A.weight',
    ],
    [
      'lora_transformer_transformer_blocks_0_attn_to_q.lora_down.weight',
      'transformer_blocks.0.attn.to_q.lora_down.weight',
    ],
    // a key with no dot after a kohya prefix
    ['lora_unet_transformer_blocks_0_attn_to_q', 'transformer_blocks.0.attn.to_q'],
  ])('%s', (key, expected) => {
    expect(normalizeLoraKey(key)).toBe(expected);
  });

  it('does not strip a prefix twice or from the middle', () => {
    expect(normalizeLoraKey('diffusion_model.transformer.x.lora_A.weight')).toBe(
      'transformer.x.lora_A.weight',
    );
    expect(normalizeLoraKey('a.diffusion_model.b')).toBe('a.diffusion_model.b');
  });
});

describe('the Qwen fixture patterns on real key styles (research/11)', () => {
  const { match } = ManifestSchema.parse(qwenImage21Manifest).loras ?? {};
  const keys = (match?.keys ?? []).map((source) => new RegExp(source));
  const forbid = (match?.forbidKeys ?? []).map((source) => new RegExp(source));
  const inDim = new RegExp(match?.inDim?.key ?? '(?!)');

  const QWEN_STYLES = [
    [
      'transformer_blocks.0.attn.to_q.lora_A.default.weight',
      'transformer_blocks.0.img_mlp.net.0.proj.lora_A.default.weight',
    ],
    [
      'diffusion_model.transformer_blocks.0.attn.to_q.lora_A.weight',
      'diffusion_model.transformer_blocks.0.txt_mlp.net.2.lora_A.weight',
    ],
    [
      'transformer.transformer_blocks.0.attn.to_q.lora.down.weight',
      'transformer.transformer_blocks.0.img_mlp.net.0.proj.lora.down.weight',
    ],
    [
      'lora_unet_transformer_blocks_0_attn_to_q.lora_down.weight',
      'lora_unet_transformer_blocks_0_img_mlp_net_0_proj.lora_down.weight',
    ],
    [
      'lycoris_transformer_blocks_0_attn_to_q.lokr_w1',
      'lycoris_transformer_blocks_0_txt_mlp_net_2.lokr_w1',
    ],
  ] as const;

  it.each(QWEN_STYLES)('accepts the style of %s', (attn, mlp) => {
    const normal = [attn, mlp].map(normalizeLoraKey);
    for (const pattern of keys) {
      expect(normal.some((key) => pattern.test(key))).toBe(true);
    }
    expect(normal.some((key) => forbid.some((pattern) => pattern.test(key)))).toBe(false);
  });

  it('forbids Krea 2 and FLUX.2 keys', () => {
    const krea = normalizeLoraKey('transformer.transformer_blocks.3.attn.to_gate.lora_A.weight');
    const fusion = normalizeLoraKey('transformer.text_fusion.refiner_blocks.0.attn.lora_A.weight');
    const flux = normalizeLoraKey('diffusion_model.single_blocks.5.linear1.lora_A.weight');
    for (const key of [krea, fusion, flux]) {
      expect(forbid.some((pattern) => pattern.test(key))).toBe(true);
    }
  });

  it('inDim.key picks the A / down tensor of any block in every style, not B / up', () => {
    const a = [
      'transformer_blocks.0.attn.to_q.lora_A.default.weight',
      'diffusion_model.transformer_blocks.0.attn.to_q.lora_A.weight',
      'transformer.transformer_blocks.0.attn.to_q.lora.down.weight',
      'lora_unet_transformer_blocks_0_attn_to_q.lora_down.weight',
    ];
    for (const key of a) {
      expect(inDim.test(normalizeLoraKey(key))).toBe(true);
    }
    expect(
      inDim.test(normalizeLoraKey('transformer.transformer_blocks.0.attn.to_q.lora_B.weight')),
    ).toBe(false);
    expect(
      inDim.test(normalizeLoraKey('transformer.transformer_blocks.0.attn.to_q.lora.up.weight')),
    ).toBe(false);
    // Any block will do: a LoRA that skips block 0 can still show its input size.
    expect(
      inDim.test(normalizeLoraKey('transformer.transformer_blocks.17.attn.to_q.lora_A.weight')),
    ).toBe(true);
  });
});
