import { describe, expect, it } from 'vitest';

import { applyRecipes, IDENTITY_IDS } from './graph-recipes.ts';
import { modeInputs } from './manifest.ts';

import type { ComfyGraph } from './adapter-object-info.ts';
import type { AreaPicture } from './area-pictures.ts';
import type { ManifestMode } from './manifest.ts';
import type { RecipeJob } from './graph-recipes.ts';
import type { ResolvedImage } from './resolved-job.ts';
import type { RecipeAnchors } from './template-bindings.ts';

const file = (index: number): ResolvedImage => ({
  ref: `ast_00000000${String(index)}0`,
  sha256: String(index).repeat(64),
  path: `E:\\in\\${String(index)}.png`,
  width: 512,
  height: 512,
});
const box = { x: 0, y: 0, width: 200, height: 200 };
const JOB: RecipeJob = {
  width: 1024,
  height: 1024,
  steps: 20,
  refs: [],
  init: file(1),
  mask: file(2),
  detail: { strength: 0.4, boxes: [box, { ...box, x: 250 }] },
};
const GRAPH: ComfyGraph = {
  '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'm.safetensors' } },
  '2': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
  '3': {
    class_type: 'KSampler',
    inputs: { model: ['1', 0], latent_image: ['2', 0], steps: 20, denoise: 1 },
  },
  '4': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['1', 2] } },
  '5': { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: 'x' } },
};
const ANCHORS: RecipeAnchors = {
  latent: { node: '3', input: 'latent_image' },
  vae: { node: '1', output: 2 },
  picture: { node: '5', input: 'images' },
  strength: { by: 'denoise', node: '3', input: 'denoise' },
};

/** The graph a job of the mode builds, and the pictures it listed when asked for them. */
const built = (mode: ManifestMode, pictures?: AreaPicture[]) => {
  const graph = structuredClone(GRAPH);
  applyRecipes(graph, ANCHORS, JOB, { inputs: modeInputs(mode), ids: IDENTITY_IDS, pictures });
  return graph;
};

const previews = (graph: ComfyGraph): string[] =>
  Object.keys(graph).filter((id) => graph[id]?.class_type === 'PreviewImage');

describe('the pictures the area passes show apart', () => {
  it('a detail graph of two areas gets four previews from 9000, each named in the list', () => {
    const pictures: AreaPicture[] = [];
    const graph = built({ init: true }, pictures);
    expect(previews(graph)).toEqual(['9000', '9001', '9002', '9003']);
    expect(pictures).toEqual([
      { node: '9000', pass: 'detail', area: 1, role: 'crop' },
      { node: '9001', pass: 'detail', area: 1, role: 'redraw' },
      { node: '9002', pass: 'detail', area: 2, role: 'crop' },
      { node: '9003', pass: 'detail', area: 2, role: 'redraw' },
    ]);
    // the crop is the enlarged node of its area, the redraw the decode of the sampler's copy
    expect(graph['9000']?.inputs.images).toEqual(['402', 0]);
    expect(graph[(graph['9001']?.inputs.images as [string, number])[0]]?.class_type).toBe(
      'VAEDecode',
    );
  });

  it('the area edit shows its redraw first, then the detail areas; asked for nothing, no node is added', () => {
    const pictures: AreaPicture[] = [];
    built({ init: true, mask: true, size: 'init' }, pictures);
    expect(pictures.map(({ pass, area, role }) => [pass, area, role])).toEqual([
      ['edit', undefined, 'redraw'],
      ['detail', 1, 'crop'],
      ['detail', 1, 'redraw'],
      ['detail', 2, 'crop'],
      ['detail', 2, 'redraw'],
    ]);
    expect(previews(built({ init: true }))).toEqual([]);
  });
});
