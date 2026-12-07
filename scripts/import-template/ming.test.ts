/**
 * The two modes of a model whose template carries a prompt-expansion branch (text to image) and a box loop (edit), as the converter
 * builds them over the whole node list: the expansion and its second encoder never enter the graph, the edit's prompt is cut from
 * what feeds it, and a preview of the boxes is no part of the job. The workflows are cut down to the nodes that matter.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  bindGraph,
  convertWorkflow,
  pictureModeOf,
} from '../../packages/core/src/template-catalog/index.ts';
import { input, link, model, node, simpleT2i, workflow } from './testing.ts';

import type { ComfyGraph, ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type { UiNode, UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';

const nodeList = JSON.parse(
  readFileSync(
    join(
      import.meta.dirname,
      '..',
      '..',
      'adapters',
      'comfy-template',
      'node-lists',
      'object-info-v0.44.2.json',
    ),
    'utf8',
  ),
) as ObjectInfoFixture;

/** The workflow converted and bound; a refusal fails the test with its words. */
const bound = (ui: UiWorkflow) => {
  const converted = convertWorkflow(ui, nodeList);
  if (!converted.ok) {
    throw new Error(JSON.stringify(converted.refusals));
  }
  const result = bindGraph(converted.value, nodeList.specs);
  if (!result.ok) {
    throw new Error(JSON.stringify(result));
  }
  return result.value;
};

const classesOf = (graph: ComfyGraph): string[] =>
  Object.values(graph).map((one) => one.class_type);

/** The text-to-image shape: the encoder's text comes from a text generator that expands the prompt with a second encoder. */
function expanded(): UiWorkflow {
  const base = simpleT2i();
  const nodes = (base.nodes ?? []).map((one) =>
    one.id === 2
      ? node(2, 'CLIPTextEncode', [''], { inputs: [input('clip', 39), input('text', 50, true)] })
      : one,
  );
  return workflow(
    [
      ...nodes,
      node(20, 'TextGenerateV2', ['a poster of a radio', 512, 'off'], {
        inputs: [input('clip', 51)],
      }),
      node(21, 'CLIPLoader', ['expander.safetensors', 'stable_diffusion', 'default'], {
        models: [model('expander.safetensors', 'text_encoders', 'owner/expander')],
      }),
    ],
    // the base's links are all of the array form (`simpleT2i` builds them by `link`)
    [
      ...((base.links ?? []) as readonly (readonly unknown[])[]),
      link(50, [20, 0], [2, 1]),
      link(51, [21, 0], [20, 0]),
    ],
  );
}

describe('a prompt-expansion branch', () => {
  it('is cut: the encoder takes the generator’s own text and its loader is no part of the graph', () => {
    const value = bound(expanded());
    expect(classesOf(value.graph)).not.toContain('TextGenerateV2');
    expect(value.graph['2']?.inputs.text).toBe('a poster of a radio');
    expect(value.graph['21']).toBeUndefined();
    expect(value.bindings.positive).toEqual({ node: '2', input: 'text' });
  });
});

/** The edit shape: a picture and its size, an encoder whose prompt a box loop builds, and a preview of the boxes beside the save. */
function edit(options: { save: boolean } = { save: true }): UiWorkflow {
  const boxes: UiNode = node(15, 'CreateBoundingBoxes', [896, 1152, [{ x: 0, y: 0 }], 0], {
    inputs: [input('background', 60)],
  });
  return workflow(
    [
      node(1, 'UNETLoader', ['edit.safetensors', 'default'], {
        models: [model('edit.safetensors', 'diffusion_models', 'owner/edit')],
      }),
      node(13, 'CLIPLoader', ['encoder.safetensors', 'qwen_image', 'default'], {
        models: [model('encoder.safetensors', 'text_encoders', 'owner/edit')],
      }),
      node(14, 'VAELoader', ['vae.safetensors'], {
        models: [model('vae.safetensors', 'vae', 'owner/edit')],
      }),
      node(10, 'LoadImage', ['picture.png', 'image']),
      node(11, 'ResizeImageMaskNode', ['scale total pixels', 1, 'area'], {
        mode: 4,
        inputs: [input('input', 61)],
      }),
      node(12, 'GetImageSize', undefined, { inputs: [input('image', 62)] }),
      node(5, 'EmptyLatentImage', [1024, 1024, 1], {
        inputs: [input('width', 63, true), input('height', 64, true)],
      }),
      node(2, 'TextEncodeMingImageEdit', [''], {
        inputs: [
          input('clip', 65),
          input('images.image_1', 66),
          input('vae', 67),
          input('prompt', 68, true),
        ],
      }),
      boxes,
      node(16, 'BasicGuider', undefined, {
        inputs: [input('model', 69), input('conditioning', 70)],
      }),
      node(17, 'BasicScheduler', ['simple', 12, 1], { inputs: [input('model', 71)] }),
      node(18, 'RandomNoise', [43, 'randomize']),
      node(19, 'KSamplerSelect', ['euler']),
      node(4, 'SamplerCustomAdvanced', undefined, {
        inputs: [
          input('noise', 72),
          input('guider', 73),
          input('sampler', 74),
          input('sigmas', 75),
          input('latent_image', 76),
        ],
      }),
      node(6, 'VAEDecode', undefined, { inputs: [input('samples', 77), input('vae', 78)] }),
      ...(options.save ? [node(7, 'SaveImage', ['out'], { inputs: [input('images', 79)] })] : []),
      node(8, 'PreviewImage', undefined, { inputs: [input('images', 80)] }),
    ],
    [
      link(60, [10, 0], [15, 0]),
      link(61, [10, 0], [11, 0]),
      link(62, [11, 0], [12, 0]),
      link(63, [12, 0], [5, 0]),
      link(64, [12, 1], [5, 1]),
      link(65, [13, 0], [2, 0]),
      link(66, [10, 0], [2, 1]),
      link(67, [14, 0], [2, 2]),
      link(68, [15, 2], [2, 3]),
      link(69, [1, 0], [16, 0]),
      link(70, [2, 0], [16, 1]),
      link(71, [1, 0], [17, 0]),
      link(72, [18, 0], [4, 0]),
      link(73, [16, 0], [4, 1]),
      link(74, [19, 0], [4, 2]),
      link(75, [17, 0], [4, 3]),
      link(76, [5, 0], [4, 4]),
      link(77, [4, 0], [6, 0]),
      link(78, [14, 0], [6, 1]),
      link(79, [6, 0], [7, 0]),
      link(80, [15, 0], [8, 0]),
    ],
  );
}

describe('an edit whose prompt a box loop builds', () => {
  it('binds the prompt, the reference and the picture’s size, and leaves the boxes out', () => {
    const value = bound(edit());
    const classes = classesOf(value.graph);
    for (const left of ['CreateBoundingBoxes', 'PreviewImage', 'ResizeImageMaskNode']) {
      expect(classes).not.toContain(left);
    }
    expect(value.graph['2']?.inputs.prompt).toBe('');
    expect(value.bindings.positive).toEqual({ node: '2', input: 'prompt' });
    expect(value.graph['5']?.inputs.width).toEqual(['12', 0]);
    expect(value.graph['12']?.inputs.image).toEqual(['10', 0]);
    expect(value.bindings.recipe?.refs?.slots).toContain('images.image_1');
  });

  it('makes a mode that takes boxes, up to the loop’s own count', () => {
    const value = bound(edit());
    expect(pictureModeOf(value.graph, value.bindings)?.mode.boxes).toBe(12);
  });

  it('stays refused when no save stands beside the preview of the boxes', () => {
    const converted = convertWorkflow(edit({ save: false }), nodeList);
    expect(converted.ok).toBe(false);
  });
});
