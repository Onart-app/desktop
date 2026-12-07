import { describe, expect, it } from 'vitest';

import { makeHeldGraph } from './held-graph.ts';
import { loadGraph } from './load-graph.ts';
import { GGUF_LOADERS, TEST_LOADERS } from './testing/loader-table.ts';

const withPack = makeHeldGraph(GGUF_LOADERS);
const without = makeHeldGraph(TEST_LOADERS);

/** A graph of a bare family: a diffusion model and two text encoders, as an entry's converted graph names them. */
const graphOf = (unet: string, encoder: string, device = 'default'): Record<string, unknown> => ({
  '1': { class_type: 'UNETLoader', inputs: { unet_name: unet, weight_dtype: 'default' } },
  '2': { class_type: 'CLIPLoader', inputs: { clip_name: encoder, type: 'qwen_image', device } },
  '3': { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
  '4': { class_type: 'KSampler', inputs: { model: ['1', 0], seed: 1 } },
});

describe('a GGUF file picks its loader', () => {
  it('names the twin class, without the inputs the twin lacks, in the job, the parts, the load graph and the files', () => {
    const graph = graphOf('m-Q4_K_M.GGUF', 'enc.safetensors');
    const parts = withPack.partsOf(graph);
    const unet = parts.find((part) => part.role === 'diffusion');
    expect(unet).toMatchObject({ class: 'UnetLoaderGGUF', inputs: { unet_name: 'm-Q4_K_M.GGUF' } });
    expect(unet?.inputs).not.toHaveProperty('weight_dtype');
    // the encoder is a safetensors file: its class and key are what they were
    expect(parts.find((part) => part.role === 'textEncoder')).toEqual(
      without.partsOf(graph).find((part) => part.role === 'textEncoder'),
    );
    const held = withPack.heldGraph(graph);
    expect(held['1']).toEqual({ class_type: 'OnartHeld', inputs: { key: unet?.key } });
    expect(held['4']).toEqual(graph['4']);
  });

  it('keys one GGUF job and the load graph of what its model needs by one class and one key', () => {
    const graph = graphOf('m.gguf', 'enc.gguf');
    const parts = withPack.partsOf(graph);
    const jobKeys = Object.values(withPack.heldGraph(graph)).flatMap((node) => {
      const inputs = (node as { inputs: Record<string, unknown> }).inputs;
      return typeof inputs.key === 'string' ? [inputs.key] : [];
    });
    const load = Object.values(loadGraph(parts, 'vram')).map(
      (node) => (node as { inputs: Record<string, string> }).inputs,
    );
    expect(parts.map((part) => part.class).sort()).toEqual([
      'CLIPLoaderGGUF',
      'UnetLoaderGGUF',
      'VAELoader',
    ]);
    expect(load.map((one) => one.key).sort()).toEqual([...jobKeys].sort());
    expect(load.map((one) => one.class_type).sort()).toEqual(
      parts.map((part) => part.class).sort(),
    );
    const encoder = load.find((one) => one.class_type === 'CLIPLoaderGGUF');
    expect(JSON.parse(encoder?.inputs_json ?? '{}')).toEqual({
      clip_name: 'enc.gguf',
      type: 'qwen_image',
    });
  });

  it('leaves the graph as it is when the engine has no twin', () => {
    const graph = graphOf('m.gguf', 'enc.gguf');
    expect(without.heldGraph(graph)['1']).toMatchObject({ class_type: 'OnartHeld' });
    expect(without.partsOf(graph).map((part) => part.class)).toContain('UNETLoader');
    expect(without.partsOf(graph).map((part) => part.class)).not.toContain('UnetLoaderGGUF');
  });

  it('keeps every safetensors graph and key the same, with the pack or without it', () => {
    const graph = graphOf('m.safetensors', 'enc.safetensors');
    expect(withPack.partsOf(graph)).toEqual(without.partsOf(graph));
    expect(withPack.heldGraph(graph)).toEqual(without.heldGraph(graph));
  });

  it('swaps a loader of several files when any of them is a GGUF, and a whole checkpoint never', () => {
    const graph = {
      '1': {
        class_type: 'DualCLIPLoader',
        inputs: { clip_name1: 'a.safetensors', clip_name2: 'b.gguf', type: 'flux', device: 'cpu' },
      },
      '2': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'whole.gguf' } },
    };
    const parts = withPack.partsOf(graph);
    expect(parts.find((part) => part.class === 'DualCLIPLoaderGGUF')?.inputs).toEqual({
      clip_name1: 'a.safetensors',
      clip_name2: 'b.gguf',
      type: 'flux',
    });
    expect(parts.find((part) => part.role === 'diffusion')?.class).toBe('CheckpointLoaderSimple');
  });
});
