import { describe, expect, it } from 'vitest';

import { bound, classic, code, converted, fromUi } from './bind-fixtures.ts';
import { simpleT2i } from './testing.ts';

describe('KSampler path', () => {
  it('binds the prompt, negative, seed, steps, cfg, sampler, scheduler, size and the checkpoint', () => {
    const { bindings, proposal, files } = bound(fromUi(simpleT2i()));
    expect(bindings).toEqual({
      output: '7',
      positive: { node: '2', input: 'text' },
      negative: { node: '3', input: 'text' },
      seed: { node: '4', input: 'seed' },
      steps: { node: '4', input: 'steps' },
      cfg: { node: '4', input: 'cfg' },
      sampler: { node: '4', input: 'sampler_name' },
      scheduler: { node: '4', input: 'scheduler' },
      size: [{ node: '5', width: 'width', height: 'height', batch: 'batch_size' }],
      files: { checkpoint: { node: '1', input: 'ckpt_name' } },
      model: { node: '1', output: 0 },
      clip: { node: '1', output: 1 },
    });
    expect(proposal).toEqual({
      steps: 25,
      cfg: 7,
      sampler: 'dpmpp_2m',
      scheduler: 'karras',
      width: 1024,
      height: 1024,
      grid: 16,
      negative: 'a negative prompt',
    });
    expect(files).toEqual([
      expect.objectContaining({
        role: 'checkpoint',
        node: '1',
        input: 'ckpt_name',
        name: 'base.safetensors',
        directory: 'checkpoints',
      }),
    ]);
  });

  it('cuts the graph to what the output reaches', () => {
    const value = classic({
      '20': ['UNETLoader', { unet_name: 'stray.safetensors', weight_dtype: 'default' }],
    });
    const result = bound(value);
    expect(Object.keys(result.graph)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(Object.keys(result.bindings.files)).toEqual(['checkpoint']);
  });
});

describe('the text trace', () => {
  it('stops at ConditioningZeroOut: a negative fed from it has no binding', () => {
    const value = classic({
      '3': ['ConditioningZeroOut', { conditioning: ['2', 0] }],
    });
    const { bindings, proposal } = bound(value);
    expect(bindings.positive).toEqual({ node: '2', input: 'text' });
    expect(bindings.negative).toBeUndefined();
    expect(proposal.negative).toBeUndefined();
  });

  it('refuses a positive prompt that comes from ConditioningZeroOut', () => {
    const value = classic({
      '9': ['ConditioningZeroOut', { conditioning: ['3', 0] }],
      '4': [
        'KSampler',
        {
          model: ['1', 0],
          seed: 1,
          steps: 20,
          cfg: 5,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['9', 0],
          negative: ['3', 0],
          latent_image: ['5', 0],
          denoise: 1,
        },
      ],
    });
    expect(code(value)).toBe('wrong-upstream');
  });

  it('refuses a positive and a negative that are the same node', () => {
    const value = classic({
      '4': [
        'KSampler',
        {
          model: ['1', 0],
          seed: 1,
          steps: 20,
          cfg: 5,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['2', 0],
          negative: ['2', 0],
          latent_image: ['5', 0],
          denoise: 1,
        },
      ],
    });
    expect(code(value)).toBe('same-text-node');
  });

  it('refuses a text that is linked from another node instead of a value', () => {
    const value = classic({ '2': ['CLIPTextEncode', { text: ['8', 0], clip: ['1', 1] }] });
    expect(code(value)).toBe('linked-value');
  });
});

describe('refusals', () => {
  it('refuses a sampler value that is linked (a switch or a primitive would make the stored value stale)', () => {
    const value = classic({
      '4': [
        'KSampler',
        {
          model: ['1', 0],
          seed: 1,
          steps: ['8', 0],
          cfg: 5,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['5', 0],
          denoise: 1,
        },
      ],
    });
    expect(code(value)).toBe('linked-value');
  });

  it('refuses a graph with no output', () => {
    expect(code(classic({ '7': ['VAEDecode', { samples: ['4', 0], vae: ['1', 2] }] }))).toBe(
      'no-output',
    );
  });

  it('shows the output the last decode feeds: a preview beside the save changes nothing, a second pass wins', () => {
    const beside = bound(classic({ '8': ['PreviewImage', { images: ['6', 0] }] }));
    expect(beside.bindings.output).toBe('7');
    const second = (id: string, pass: string) =>
      [
        'KSampler',
        {
          model: ['1', 0],
          seed: 1,
          steps: 20,
          cfg: 5,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: [pass, 0],
          denoise: id === '9' ? 0.5 : 1,
        },
      ] as const;
    const twoPass = bound(
      classic({
        '9': second('9', '4'),
        '10': ['VAEDecode', { samples: ['9', 0], vae: ['1', 2] }],
        '11': ['PreviewImage', { images: ['10', 0] }],
      }),
    );
    expect(twoPass.bindings.output).toBe('11');
    expect(twoPass.bindings.seed).toEqual({ node: '4', input: 'seed' });
    expect(twoPass.graph['9']?.inputs.seed).toBe(1);
  });

  it('writes the prompt into the encoders of a later pass too, and leaves its sampling as the template has it', () => {
    const later = bound(
      classic({
        '12': ['CLIPTextEncode', { text: 'the second pass', clip: ['1', 1] }],
        '9': [
          'KSampler',
          {
            model: ['1', 0],
            seed: 1,
            steps: 20,
            cfg: 5,
            sampler_name: 'euler',
            scheduler: 'normal',
            positive: ['12', 0],
            negative: ['3', 0],
            latent_image: ['4', 0],
            denoise: 0.5,
          },
        ],
        '6': ['VAEDecode', { samples: ['9', 0], vae: ['1', 2] }],
      }),
    );
    expect(later.bindings.seed).toEqual({ node: '4', input: 'seed' });
    expect(later.bindings.positiveAlso).toEqual([{ node: '12', input: 'text' }]);
    const unreadable = structuredClone(later.graph);
    unreadable['12'] = { class_type: 'ConditioningCombine', inputs: {} };
    expect(code({ graph: unreadable, models: {} })).toBe('no-encoder');
  });

  it('refuses two sampler paths that both start from a latent source', () => {
    const value = classic({
      '9': ['EmptyLatentImage', { width: 512, height: 512, batch_size: 1 }],
      '8': [
        'KSampler',
        {
          model: ['1', 0],
          seed: 1,
          steps: 20,
          cfg: 5,
          sampler_name: 'euler',
          scheduler: 'normal',
          positive: ['2', 0],
          negative: ['3', 0],
          latent_image: ['9', 0],
          denoise: 1,
        },
      ],
      '10': ['LatentBatch', { samples1: ['4', 0], samples2: ['8', 0], batch_index: 0 }],
      '6': ['VAEDecode', { samples: ['10', 0], vae: ['1', 2] }],
    });
    expect(code(value)).toBe('two-samplers');
  });

  it('refuses a path with no sampler and a latent that is not an Empty*Latent*', () => {
    expect(
      code(
        converted({
          '1': ['SaveImage', { images: ['2', 0], filename_prefix: 'x' }],
          '2': ['VAEDecode', { samples: ['3', 0], vae: ['4', 0] }],
          '3': ['EmptyLatentImage', { width: 1, height: 1, batch_size: 1 }],
          '4': ['VAELoader', { vae_name: 'v' }],
        }),
      ),
    ).toBe('no-sampler');
    const value = classic({
      '5': ['VAEDecode', { samples: ['4', 0], vae: ['1', 2] }],
    });
    expect(code(value)).toBe('no-latent');
  });
});
