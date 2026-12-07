import { describe, expect, it } from 'vitest';

import { advanced, bound, classic, code } from './bind-fixtures.ts';

import type { NodeSpecs } from './bind-fixtures.ts';

const text = { multiline: true };

/** The engine's node list for the classes below: what the binder reads a shape from. */
const specs: NodeSpecs = {
  CLIPTextEncode: {
    input: { required: { text: ['STRING', text], clip: ['CLIP'] } },
    output: ['CONDITIONING'],
  },
  // One node writes both prompts and gives the positive and the negative as its first two outputs.
  PairEncoder: {
    input: {
      required: { clip: ['CLIP'], prompt: ['STRING', text], negative_prompt: ['STRING', text] },
    },
    output: ['CONDITIONING', 'CONDITIONING'],
  },
  // An encoder of two texts and a latent of its own size (width and height on the node).
  SizedEncoder: {
    input: {
      required: {
        clip: ['CLIP'],
        prompt: ['STRING', text],
        negative_prompt: ['STRING', text],
        width: ['INT', { step: 32 }],
        height: ['INT', { step: 32 }],
        batch_size: ['INT'],
      },
    },
    output: ['CONDITIONING', 'CONDITIONING', 'LATENT'],
  },
  SplitEncoder: {
    input: { required: { clip: ['CLIP'], text_g: ['STRING', text], text_l: ['STRING', text] } },
    output: ['CONDITIONING'],
  },
  EmptyLatentImage: {
    input: {
      required: { width: ['INT', { step: 8 }], height: ['INT', { step: 8 }], batch_size: ['INT'] },
    },
    output: ['LATENT'],
  },
  RepeatLatentBatch: {
    input: { required: { samples: ['LATENT'], amount: ['INT'] } },
    output: ['LATENT'],
  },
  ManualSigmas: {
    input: { required: { sigmas: ['STRING', { multiline: false }] } },
    output: ['SIGMAS'],
  },
  SamplerLCM: { input: { required: {} }, output: ['SAMPLER'] },
  // Adds to a prompt encoded before it: multi-line text, and no encoder.
  BoxAdder: {
    input: {
      required: { conditioning_to: ['CONDITIONING'], clip: ['CLIP'], text: ['STRING', text] },
    },
    output: ['CONDITIONING'],
  },
};

/** The classic KSampler graph with its two encoders replaced by one node that writes both. */
const pair = (node: string, extra: Record<string, string | number> = {}) =>
  classic({
    '2': [node, { prompt: 'pos', negative_prompt: 'neg', clip: ['1', 1], ...extra }],
    '3': ['CLIPTextEncode', { text: 'unused', clip: ['1', 1] }],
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
        negative: ['2', 1],
        latent_image: ['5', 0],
        denoise: 1,
      },
    ],
  });

/** The inputs of the sampler of a test graph. */
const sampler = (value: ReturnType<typeof classic>) => {
  const node = value.graph['4'];
  if (node === undefined) {
    throw new Error('the test graph has no sampler');
  }
  return node.inputs;
};

describe('an encoder and a latent read from the node list', () => {
  it('binds the negative on the encoder that writes both, and every other text input joins the prompt', () => {
    const { bindings, proposal } = bound(pair('PairEncoder'), specs);
    expect(bindings.positive).toEqual({ node: '2', input: 'prompt' });
    expect(bindings.negative).toEqual({ node: '2', input: 'negative_prompt' });
    expect(proposal.negative).toBe('neg');
    const split = bound(
      classic({ '2': ['SplitEncoder', { text_g: 'a', text_l: 'b', clip: ['1', 1] }] }),
      specs,
    );
    expect(split.bindings.positive).toEqual({ node: '2', input: 'text_g' });
    expect(split.bindings.positiveAlso).toEqual([{ node: '2', input: 'text_l' }]);
  });

  it('refuses one encoder read twice from the same output or with its outputs swapped, and an encoder the node list does not call one', () => {
    const twice = pair('PairEncoder');
    sampler(twice).negative = ['2', 0];
    expect(code(twice, specs)).toBe('same-text-node');
    const swapped = pair('PairEncoder');
    sampler(swapped).positive = ['2', 1];
    sampler(swapped).negative = ['2', 0];
    expect(code(swapped, specs)).toBe('same-text-node');
    const adder = classic({
      '9': ['CLIPTextEncode', { text: 'the prompt', clip: ['1', 1] }],
      '2': ['BoxAdder', { conditioning_to: ['9', 0], text: 'a box', clip: ['1', 1] }],
    });
    expect(code(adder, specs)).toBe('no-encoder');
    expect(code(pair('PairEncoder'))).toBe('no-encoder');
    expect(code(pair('EmptyLatentImage', { width: 1, height: 1, batch_size: 1 }), specs)).toBe(
      'no-encoder',
    );
  });

  it('takes the size from a latent that comes out of the encoder, with the grid of its inputs', () => {
    const value = pair('SizedEncoder', { width: 1024, height: 768, batch_size: 1 });
    sampler(value).latent_image = ['2', 2];
    delete value.graph['5'];
    const { bindings, proposal } = bound(value, specs);
    expect(bindings.size).toEqual([
      { node: '2', width: 'width', height: 'height', batch: 'batch_size' },
    ]);
    expect(proposal).toMatchObject({ width: 1024, height: 768, grid: 32 });
  });

  it('follows the latent back through a node that takes and gives one, and keeps the grid at 16 for a finer node', () => {
    const value = classic({
      '9': ['RepeatLatentBatch', { samples: ['5', 0], amount: 2 }],
    });
    sampler(value).latent_image = ['9', 0];
    expect(bound(value, specs).proposal.grid).toBe(16);
    expect(code(value)).toBe('no-latent');
  });
});

describe('a schedule or a sampler with nothing to bind', () => {
  it('binds no steps for fixed sigmas, counting the step count from them, and no sampler name for a node that holds none', () => {
    const value = advanced(
      ['CFGGuider', { model: ['1', 0], positive: ['10', 0], negative: ['11', 0], cfg: 1 }],
      {
        '15': ['ManualSigmas', { sigmas: '1, 0.8, 0.5, 0' }],
        '14': ['SamplerLCM', {}],
      },
    );
    const { bindings, proposal } = bound(value, specs);
    expect(bindings.steps).toBeUndefined();
    expect(bindings.sampler).toBeUndefined();
    expect(bindings.scheduler).toBeUndefined();
    expect(proposal).toMatchObject({ steps: 3, sampler: undefined });
  });
});
