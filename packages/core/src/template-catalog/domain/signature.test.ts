import { describe, expect, it } from 'vitest';

import { readFileHeader } from './signature.ts';

/** A safetensors header's JSON: every tensor with a shape (the offsets and dtype do not matter to the reader). */
const header = (
  tensors: Record<string, number[]>,
  metadata?: Record<string, string>,
): Record<string, unknown> => ({
  ...(metadata === undefined ? {} : { __metadata__: metadata }),
  ...Object.fromEntries(
    Object.entries(tensors).map(([key, shape]) => [key, { dtype: 'F16', shape }]),
  ),
});

/** The diffusion part of a made-up FLUX-like model, `guidance_in` the one key dev has and schnell lacks. */
const BLOCKS = Object.fromEntries(
  Array.from({ length: 6 }, (_, at) => [`double_blocks.${String(at)}.img_attn.qkv.weight`, [9, 3]]),
);
const dev = { ...BLOCKS, 'guidance_in.in_layer.weight': [3, 256] };
const schnell = BLOCKS;

const under = (prefix: string, tensors: Record<string, number[]>): Record<string, number[]> =>
  Object.fromEntries(Object.entries(tensors).map(([key, shape]) => [`${prefix}${key}`, shape]));

const signatureOf = (raw: unknown) => readFileHeader(raw)?.signature;

describe('readFileHeader', () => {
  it('reads one family from a bare file, a whole checkpoint and a quantised one', () => {
    const bare = signatureOf(header(dev));
    const whole = signatureOf(
      header({
        ...under('model.diffusion_model.', dev),
        'first_stage_model.decoder.conv_in.weight': [4, 4],
        'text_encoders.clip_l.transformer.embed.weight': [5, 5],
      }),
    );
    const fp8 = signatureOf(
      header({
        ...under('model.diffusion_model.', dev),
        'model.diffusion_model.scaled_fp8': [0],
        'model.diffusion_model.double_blocks.0.img_attn.qkv.comfy_quant': [8],
        'model.diffusion_model.double_blocks.0.img_attn.qkv.weight_scale': [],
        'model.diffusion_model.double_blocks.0.img_attn.qkv.input_scale': [],
        'model.diffusion_model.double_blocks.1.img_attn.qkv.scale_weight': [],
        'model.diffusion_model.double_blocks.1.img_attn.qkv.weight_scale_2': [],
        'model.diffusion_model.double_blocks.1.img_attn.qkv.comfy_attention.config': [3],
      }),
    );
    expect(bare).toBeDefined();
    expect(whole).toEqual(bare);
    expect(fp8).toEqual(bare);
  });

  it('keeps apart a model that differs by one key, by a shape, or by the metadata that names the model', () => {
    const base = signatureOf(header(dev));
    expect(signatureOf(header(schnell))?.exact).not.toBe(base?.exact);
    // same keys, one shape apart: `names` still agree, `exact` does not
    const canny = signatureOf(header({ ...dev, 'double_blocks.0.img_attn.qkv.weight': [9, 6] }));
    expect(canny?.names).toBe(base?.names);
    expect(canny?.exact).not.toBe(base?.exact);
    const config = (transformer: object) => ({ config: JSON.stringify({ transformer }) });
    const zImage = signatureOf(header(dev, config({ image_model: 'z_image' })));
    const ming = signatureOf(header(dev, config({ image_model: 'ming_image' })));
    expect(zImage?.exact).not.toBe(ming?.exact);
    expect(zImage?.names).toBe(ming?.names);
  });

  it('says what else the file holds: the VAE and encoders, one of them, or neither', () => {
    const shapeOf = (extra: Record<string, number[]>) =>
      readFileHeader(header({ ...dev, ...extra }))?.shape;
    expect(shapeOf({})).toBe('bare');
    expect(shapeOf({ 'first_stage_model.a.weight': [1] })).toBe('half');
    expect(shapeOf({ 'vae.a.weight': [1], 'conditioner.embedders.0.transformer.w': [1] })).toBe(
      'whole',
    );
  });

  it('reads no header from what is not one', () => {
    expect(readFileHeader('x')).toBeUndefined();
    expect(readFileHeader({ __metadata__: { a: 'b' } })).toBeUndefined();
    expect(readFileHeader(header({ scaled_fp8: [0] }))).toBeUndefined();
  });
});
