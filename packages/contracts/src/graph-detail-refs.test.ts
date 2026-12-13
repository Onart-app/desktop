import { describe, expect, it } from 'vitest';

import { applyRecipes, idsAbove } from './graph-recipes.ts';
import { modeInputs } from './manifest.ts';

import type { ComfyGraph } from './adapter-object-info.ts';
import type { ResolvedImage } from './resolved-job.ts';
import type { RecipeAnchors } from './template-bindings.ts';

const image = (index: number): ResolvedImage => ({
  ref: `ast_00000000${String(index)}0`,
  sha256: String(index).repeat(64),
  path: `E:\\in\\${String(index)}.png`,
  width: 512,
  height: 512,
});

/** An editing model's graph: the text encoder takes two pictures (`image1`, `image2`) and feeds the sampler. */
const GRAPH: ComfyGraph = {
  '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'm.safetensors' } },
  '2': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
  '3': {
    class_type: 'KSampler',
    inputs: {
      model: ['1', 0],
      positive: ['6', 0],
      latent_image: ['2', 0],
      steps: 20,
      denoise: 1,
    },
  },
  '4': { class_type: 'VAEDecode', inputs: { samples: ['3', 0], vae: ['1', 2] } },
  '5': { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: 'x' } },
  '6': {
    class_type: 'TextEncodeQwenImageEditPlus',
    inputs: { prompt: 'frame', clip: ['1', 1] },
  },
};
const ANCHORS: RecipeAnchors = {
  latent: { node: '3', input: 'latent_image' },
  vae: { node: '1', output: 2 },
  picture: { node: '5', input: 'images' },
  strength: { by: 'denoise', node: '3', input: 'denoise' },
  refs: { node: '6', slots: ['image1', 'image2'] },
};
const AREA = { x: 0, y: 0, width: 200, height: 200 };

/** The encoder copy of the area with its own text, after a pass of detail areas over a job with one reference. */
function ownEncoder(alone: boolean): {
  own: ComfyGraph[string] | undefined;
  frames: ComfyGraph[string] | undefined;
} {
  const graph = structuredClone(GRAPH);
  applyRecipes(
    graph,
    ANCHORS,
    {
      width: 1024,
      height: 1024,
      steps: 20,
      refs: [image(3)],
      init: image(1),
      mask: image(2),
      detail: {
        strength: 0.4,
        boxes: [
          { ...AREA, prompt: 'a red car' },
          { ...AREA, x: 250 },
        ],
        ...(alone ? { alone: true as const } : {}),
      },
    },
    {
      inputs: modeInputs({ init: true, mask: true, size: 'init', refs: { min: 0, max: 1 } }),
      ids: idsAbove(graph),
      texts: [{ node: '6', input: 'prompt' }],
    },
  );
  const own = Object.values(graph).find(
    (node) =>
      node.class_type === 'TextEncodeQwenImageEditPlus' && node.inputs.prompt === 'a red car',
  );
  return { own, frames: graph['6'] };
}

const picturesOf = (node: ComfyGraph[string] | undefined): string[] =>
  Object.keys(node?.inputs ?? {}).filter((key) => key.startsWith('image'));

describe('the conditioning of a detail area with a text of its own keeps the references', () => {
  it('after the base an area edit put in the first slot, which it leaves out', () => {
    const { own, frames } = ownEncoder(false);

    expect(picturesOf(own)).toEqual(['image2']);
    expect(own?.inputs.image2).toEqual(frames?.inputs.image2);
  });

  it('from the first slot when the detail areas stand alone', () => {
    const { own, frames } = ownEncoder(true);

    expect(picturesOf(own)).toEqual(['image1']);
    expect(own?.inputs.image1).toEqual(frames?.inputs.image1);
  });
});
