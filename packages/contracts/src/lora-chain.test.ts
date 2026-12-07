import { describe, expect, it } from 'vitest';

import { spliceLoras } from './lora-chain.ts';

import type { ComfyGraph } from './adapter-object-info.ts';

const SHA = 'a'.repeat(64);
const plain = { name: 'plain.safetensors', sha256: SHA, strength: 0.6 };
const both = { name: 'both.safetensors', sha256: SHA, strength: 0.8, encoder: true as const };

/** A checkpoint loader, an encoder reading its clip and a sampler reading its model. */
const graph = (): ComfyGraph => ({
  '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'm.safetensors' } },
  '2': { class_type: 'CLIPTextEncode', inputs: { text: 'x', clip: ['1', 1] } },
  '3': { class_type: 'KSampler', inputs: { model: ['1', 0], positive: ['2', 0] } },
});
const MODEL = { node: '1', output: 0 };
const CLIP = { node: '1', output: 1 };

describe('spliceLoras', () => {
  it('chains a LoRA with an encoder half through both outputs, and every reader reads the end', () => {
    const spliced = graph();
    spliceLoras(spliced, MODEL, [both], CLIP);
    expect(spliced['4']).toEqual({
      class_type: 'LoraLoader',
      inputs: {
        model: ['1', 0],
        clip: ['1', 1],
        lora_name: 'both.safetensors',
        strength_model: 0.8,
        strength_clip: 0.8,
      },
    });
    expect(spliced['3']?.inputs.model).toEqual(['4', 0]);
    expect(spliced['2']?.inputs.clip).toEqual(['4', 1]);
  });

  it('keeps the model-only node for a LoRA without the half, and passes the clip through a mixed chain', () => {
    const spliced = graph();
    spliceLoras(spliced, MODEL, [plain, both, plain], CLIP);
    expect(['4', '5', '6'].map((id) => spliced[id]?.class_type)).toEqual([
      'LoraLoaderModelOnly',
      'LoraLoader',
      'LoraLoaderModelOnly',
    ]);
    expect(spliced['5']?.inputs.clip).toEqual(['1', 1]);
    expect(spliced['2']?.inputs.clip).toEqual(['5', 1]);
    expect(spliced['3']?.inputs.model).toEqual(['6', 0]);
  });

  it('leaves the graph as it was for a LoRA without the half, or when there is no clip to bind', () => {
    const before = graph();
    const expected = graph();
    spliceLoras(expected, MODEL, [plain]);
    const withClip = graph();
    spliceLoras(withClip, MODEL, [plain], CLIP);
    expect(withClip).toEqual(expected);
    const noClip = graph();
    spliceLoras(noClip, MODEL, [both]);
    expect(noClip['4']?.class_type).toBe('LoraLoaderModelOnly');
    expect(noClip['2']).toEqual(before['2']);
  });
});
