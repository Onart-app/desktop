import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { canonicalJson } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeHeldGraph, parseMemoryReply } from './held-graph.ts';
import { loadGraph } from './load-graph.ts';
import { buildPostProcessJob } from './postprocess-graphs.ts';
import { TEST_LOADERS } from './testing/loader-table.ts';

import type { EnginePostJob } from '@onart/contracts';

const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8')) as Record<
    string,
    unknown
  >;

const { heldGraph, heldPartOf, ownFiles, partsOf } = makeHeldGraph(TEST_LOADERS);

const HASH = 'a'.repeat(64);
const UPSCALE: EnginePostJob = {
  jobId: 'job_0123456789',
  kind: 'upscale-2048',
  input: { name: `${HASH}.png`, sha256: HASH, source: 'E:\\out\\a.png' },
  source: { width: 1024, height: 1280 },
  target: { width: 1638, height: 2048 },
};

/** The `key` input of every node that has one (the held lookups and the load nodes). */
const keysOf = (graph: Record<string, unknown>): string[] =>
  Object.values(graph).flatMap((node) => {
    const inputs = (node as { inputs?: Record<string, unknown> }).inputs;
    return typeof inputs?.key === 'string' ? [inputs.key] : [];
  });

describe('a loader of a file the engine makes itself', () => {
  it('stays in the graph and has no part to hold', () => {
    const graph = {
      '1': { class_type: 'VAELoader', inputs: { vae_name: 'pixel_space' } },
      '2': { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
    };
    expect(heldGraph(graph)['1']).toEqual(graph['1']);
    expect(heldGraph(graph)['2']).not.toEqual(graph['2']);
    expect(partsOf(graph).map((part) => part.file)).toEqual(['ae.safetensors']);
  });
});

describe('a loader is read from the node list, not guessed from its name', () => {
  it('holds a ControlNet as a part of its own role, named by its file', () => {
    const graph = {
      '1': { class_type: 'ControlNetLoader', inputs: { control_net_name: 'canny.pth' } },
    };
    const [part] = partsOf(graph);
    expect(part).toMatchObject({
      role: 'controlNet',
      class: 'ControlNetLoader',
      file: 'canny.pth',
    });
    expect(part?.key).toMatch(/^controlNet:[0-9a-f]{16}$/);
    expect(heldGraph(graph)['1']).toEqual({
      class_type: 'OnartHeld',
      inputs: { key: part?.key },
    });
  });

  it('names every file of a loader that takes several, and not the config a checkpoint loader also takes', () => {
    const two = {
      class_type: 'LTXAVTextEncoderLoader',
      inputs: {
        text_encoder: 'gemma.safetensors',
        ckpt_name: 'ltx.safetensors',
        device: 'default',
      },
    };
    const config = {
      class_type: 'CheckpointLoader',
      inputs: { config_name: 'v1.yaml', ckpt_name: 'sd15.safetensors' },
    };
    expect(
      partsOf({ '1': two, '2': config })
        .map((part) => part.file)
        .sort(),
    ).toEqual(['gemma.safetensors, ltx.safetensors', 'sd15.safetensors']);
  });

  it('leaves a loader that takes a link at its load, and the LoRA loaders, to the engine, and says which file it reads', () => {
    const graph = {
      '1': {
        class_type: 'DiffControlNetLoader',
        inputs: { model: ['9', 0], control_net_name: 'diff.pth' },
      },
      '2': {
        class_type: 'LoraLoaderModelOnly',
        inputs: { model: ['9', 0], lora_name: 'a.safetensors', strength_model: 1 },
      },
      '3': { class_type: 'LoadImage', inputs: { image: 'in.png' } },
    };
    expect(heldGraph(graph)).toEqual(graph);
    expect(partsOf(graph)).toEqual([]);
    expect(ownFiles(graph)).toEqual(['diff.pth']); // the LoRA is the panel's business, a picture is no model
  });

  it('keeps the key of every part of today: the role, the class and the literal inputs make it', () => {
    const today: [string, Record<string, string>, string][] = [
      ['UNETLoader', { unet_name: 'u.safetensors', weight_dtype: 'default' }, 'diffusion'],
      ['CheckpointLoaderSimple', { ckpt_name: 'c.safetensors' }, 'diffusion'],
      ['CLIPLoader', { clip_name: 'e.safetensors', type: 'qwen_image' }, 'textEncoder'],
      ['DualCLIPLoader', { clip_name1: 'a', clip_name2: 'b', type: 'flux' }, 'textEncoder'],
      ['TripleCLIPLoader', { clip_name1: 'a', clip_name2: 'b', clip_name3: 'c' }, 'textEncoder'],
      [
        'QuadrupleCLIPLoader',
        { clip_name1: 'a', clip_name2: 'b', clip_name3: 'c', clip_name4: 'd' },
        'textEncoder',
      ],
      ['VAELoader', { vae_name: 'ae.safetensors' }, 'vae'],
      ['UpscaleModelLoader', { model_name: 'x4.pth' }, 'upscaler'],
      ['OnartCutout', { mode: 'base' }, 'cutout'],
    ];
    for (const [cls, inputs, role] of today) {
      const part = heldPartOf(cls, inputs);
      const hash = createHash('sha1').update(cls).update(canonicalJson(inputs)).digest('hex');
      expect(part?.key, cls).toBe(`${role}:${hash.slice(0, 16)}`);
    }
    // the file names of the old rule (`…name\d*`) are the files the table reads
    expect(
      heldPartOf('DualCLIPLoader', { clip_name1: 'a', clip_name2: 'b', type: 'flux' })?.file,
    ).toBe('a, b');
    expect(heldPartOf('UNETLoader', { unet_name: 'u', weight_dtype: 'default' })?.file).toBe('u');
  });
});

describe('heldGraph: the loaders of a job become held lookups', () => {
  it.each([
    ['Qwen-Image 2.1 text to image', fixture('graph-qwen-image-2-1.json')],
    ['upscale-2048', buildPostProcessJob(UPSCALE).payload],
    ['cutout (OnartCutout stays as it is)', fixture('graph-cutout.json')],
  ])('rewrites the %s graph as the golden', (_name, graph) => {
    expect(heldGraph(graph)).toMatchSnapshot();
  });
});

describe('the part keys:one key for a job, its held graph and its load graph', () => {
  it('keys the parts the same whatever the order of the graph, in the job, the held graph and the load graph', () => {
    const graph = fixture('graph-qwen-image-2-1.json');
    const reversed = Object.fromEntries(Object.entries(graph).reverse());
    // each node's inputs reversed too: the key hashes the canonical (sorted-key) JSON, not the entry order
    const inputsReversed = Object.fromEntries(
      Object.entries(graph).map(([id, value]) => {
        const node = value as { inputs?: Record<string, unknown> };
        return [
          id,
          node.inputs === undefined
            ? value
            : { ...node, inputs: Object.fromEntries(Object.entries(node.inputs).reverse()) },
        ];
      }),
    );
    const keys = partsOf(graph).map((part) => part.key);
    expect(partsOf(reversed).map((part) => part.key)).toEqual(keys);
    expect(partsOf(inputsReversed).map((part) => part.key)).toEqual(keys);
    expect([...new Set(keysOf(heldGraph(graph)))].sort()).toEqual(keys);
    expect(keysOf(loadGraph(partsOf(graph), 'vram')).sort()).toEqual(keys);
  });
});

describe('parseMemoryReply:GET /onart/memory', () => {
  it('reads a recorded reply into the held parts and the untracked patchers with their file', () => {
    const memory = parseMemoryReply({
      held: [
        {
          key: 'diffusion:0123456789abcdef',
          class: 'UNETLoader',
          sizeBytes: 7_400_000_000,
          vramBytes: 5_600_000_000,
        },
      ],
      untracked: [
        {
          class: 'CheckpointLoaderSimple',
          file: 'sd15.safetensors',
          sizeBytes: 2_000_000_000,
          vramBytes: 0,
        },
      ],
      reservedBytes: 6_000_000_000,
      allocatedBytes: 5_000_000_000,
    });
    expect(memory.held).toEqual([
      expect.objectContaining({ key: 'diffusion:0123456789abcdef', vramBytes: 5_600_000_000 }),
    ]);
    expect(memory.untracked).toEqual([
      expect.objectContaining({ file: 'sd15.safetensors', sizeBytes: 2_000_000_000 }),
    ]);
    expect(() => parseMemoryReply({ held: 'none' })).toThrow();
  });

  it('keeps `rests` of a part with no patcher', () => {
    const memory = parseMemoryReply({
      held: [
        {
          key: 'styleModel:0123456789abcdef',
          class: 'StyleModelLoader',
          sizeBytes: 5,
          vramBytes: 0,
          rests: true,
        },
      ],
      untracked: [],
      reservedBytes: 0,
      allocatedBytes: 0,
    });
    expect(memory.held[0]?.rests).toBe(true);
  });

  it('keeps the latent format a held diffusion model reports, a model with no decoder included', () => {
    const memory = parseMemoryReply({
      held: [
        {
          key: 'diffusion:0123456789abcdef',
          class: 'UNETLoader',
          sizeBytes: 5,
          vramBytes: 5,
          latent: { decoder: 'taef1_decoder', rgb: true, factor: 8 },
        },
        {
          key: 'diffusion:fedcba9876543210',
          class: 'UNETLoader',
          sizeBytes: 5,
          vramBytes: 5,
          latent: { decoder: null, rgb: false, factor: 32 },
        },
      ],
      untracked: [],
      reservedBytes: 0,
      allocatedBytes: 0,
    });
    expect(memory.held.map((part) => part.latent)).toEqual([
      { decoder: 'taef1_decoder', rgb: true, factor: 8 },
      { decoder: null, rgb: false, factor: 32 },
    ]);
  });

  it('reads a latent it cannot use as unknown and keeps the rest of the reply', () => {
    const memory = parseMemoryReply({
      held: [
        {
          key: 'diffusion:0123456789abcdef',
          class: 'UNETLoader',
          sizeBytes: 5,
          vramBytes: 5,
          latent: { decoder: 'Tae-Next', rgb: true, factor: 8 },
        },
      ],
      untracked: [],
      reservedBytes: 0,
      allocatedBytes: 0,
    });
    expect(memory.held).toHaveLength(1);
    expect(memory.held[0]?.latent).toBeUndefined();
  });
});
