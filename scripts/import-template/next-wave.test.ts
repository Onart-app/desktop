/**
 * The graph shapes that kept edit, inpaint and ControlNet templates out of the run-time build, each pinned by the graph the
 * converter and binder make of it over the engine's whole node list, and checked as the build checks it (`checkGraph`). The
 * workflows are the text-to-image base of `simpleT2i` with one shape of a real template cut into it.
 */
import { describe, expect, it } from 'vitest';

import { bindGraph, convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import { BASE, built, cut, graphWith, LOAD, nodeList, picture, sampler } from './next-wave-kit.ts';
import { input, link, node } from './testing.ts';

/** A socket with its type, as a subgraph instance lists it. */
const typed = (name: string, type: string, linked: number) => ({ name, type, link: linked });

describe('a bypassed node', () => {
  it('leaves an optional input of its consumer unset when it has nothing to hand on (an edit template’s second picture)', () => {
    const ui = cut(
      [
        picture(10),
        picture(11, 4),
        node(12, 'ImageStitch', ['right', true, 0, 'white'], {
          inputs: [input('image1', 50), input('image2', 51)],
        }),
        node(13, 'VAEEncode', undefined, { inputs: [input('pixels', 52), input('vae', 53)] }),
      ],
      [
        link(50, [10, 0], [12, 0]),
        link(51, [11, 0], [12, 1]),
        link(52, [12, 0], [13, 0]),
        link(53, [1, 2], [13, 1]),
        link(35, [13, 0], [4, 3]),
      ],
      [35],
    );
    const result = built(ui);
    expect(result.graph).toEqual(
      graphWith({
        '4': sampler({ latent_image: ['13', 0] }),
        '5': undefined,
        '10': LOAD,
        '12': {
          class_type: 'ImageStitch',
          inputs: {
            image1: ['10', 0],
            direction: 'right',
            match_image_size: true,
            spacing_width: 0,
            spacing_color: 'white',
          },
        },
        '13': { class_type: 'VAEEncode', inputs: { pixels: ['12', 0], vae: ['1', 2] } },
      }),
    );
    expect(result.issues).toEqual([]);
  });

  it('is an instance that hands each consumer the input of its output’s type, however many sockets it has', () => {
    const pass = {
      id: 'sg-pass',
      name: 'sg-pass',
      inputs: [
        { name: 'clip_vision', type: 'CLIP_VISION' },
        { name: 'model', type: 'MODEL' },
      ],
      outputs: [{ name: 'MODEL', type: 'MODEL' }],
      nodes: [node(5, 'VAEDecode')],
      links: [],
    };
    const ui = {
      ...cut(
        [
          node(20, 'sg-pass', [], {
            mode: 4,
            inputs: [typed('clip_vision', 'CLIP_VISION', 61), typed('model', 'MODEL', 60)],
          }),
          node(21, 'CLIPVisionLoader', ['sig.safetensors']),
        ],
        [link(60, [1, 0], [20, 1]), link(61, [21, 0], [20, 0]), link(38, [20, 0], [4, 0])],
        [38],
      ),
      definitions: { subgraphs: [pass] },
    };
    const result = built(ui);
    expect(result.graph).toEqual(BASE);
    expect(result.issues).toEqual([]);
  });

  it('is refused where a required input reads nothing else', () => {
    const ui = cut(
      [node(11, 'VAEEncode', undefined, { mode: 4, inputs: [input('pixels', null)] })],
      [link(35, [11, 0], [4, 3])],
      [35],
    );
    const converted = convertWorkflow(ui, nodeList);
    expect(converted.ok ? [] : converted.refusals.map((one) => one.code)).toEqual([
      'bypassed-required',
    ]);
  });
});

describe('two samplers', () => {
  const helper = node(21, 'KSampler', [5, 'fixed', 1, 1, 'euler', 'normal', 1], {
    inputs: [
      input('model', 70),
      input('positive', 71),
      input('negative', 72),
      input('latent_image', 73),
    ],
  });
  /** The helper's own chain: a latent, the sampler, a decode. */
  const helperChain = [
    helper,
    node(20, 'EmptyLatentImage', [512, 512, 1]),
    node(22, 'VAEDecode', undefined, { inputs: [input('samples', 74), input('vae', 75)] }),
  ];
  const helperLinks = [
    link(70, [1, 0], [21, 0]),
    link(71, [2, 0], [21, 1]),
    link(72, [3, 0], [21, 2]),
    link(73, [20, 0], [21, 3]),
    link(74, [21, 0], [22, 0]),
    link(75, [1, 2], [22, 1]),
  ];

  it('are one job when the helper picture of one feeds the other: the job’s sampler carries the bindings', () => {
    const ui = cut(
      [
        ...helperChain,
        node(23, 'ImageInvert', undefined, { inputs: [input('image', 76)] }),
        node(14, 'InstructPixToPixConditioning', undefined, {
          inputs: [
            input('positive', 80),
            input('negative', 81),
            input('vae', 82),
            input('pixels', 83),
          ],
        }),
      ],
      [
        ...helperLinks,
        link(76, [22, 0], [23, 0]),
        link(80, [2, 0], [14, 0]),
        link(81, [3, 0], [14, 1]),
        link(82, [1, 2], [14, 2]),
        link(83, [23, 0], [14, 3]),
        link(33, [14, 0], [4, 1]),
        link(34, [14, 1], [4, 2]),
        link(35, [14, 2], [4, 3]),
      ],
      [33, 34, 35],
    );
    const result = built(ui);
    expect(result.graph).toEqual(
      graphWith({
        '4': sampler({ positive: ['14', 0], negative: ['14', 1], latent_image: ['14', 2] }),
        '5': undefined,
        '14': {
          class_type: 'InstructPixToPixConditioning',
          inputs: { positive: ['2', 0], negative: ['3', 0], vae: ['1', 2], pixels: ['23', 0] },
        },
        '20': {
          class_type: 'EmptyLatentImage',
          inputs: { width: 512, height: 512, batch_size: 1 },
        },
        '21': {
          class_type: 'KSampler',
          inputs: {
            model: ['1', 0],
            seed: 5,
            steps: 1,
            cfg: 1,
            sampler_name: 'euler',
            scheduler: 'normal',
            positive: ['2', 0],
            negative: ['3', 0],
            latent_image: ['20', 0],
            denoise: 1,
          },
        },
        '22': { class_type: 'VAEDecode', inputs: { samples: ['21', 0], vae: ['1', 2] } },
        '23': { class_type: 'ImageInvert', inputs: { image: ['22', 0] } },
      }),
    );
    expect(result.bindings.seed).toEqual({ node: '4', input: 'seed' });
    expect(result.issues).toEqual([]);
  });

  it('are refused when the helper reads a text encoder of its own: part of the frame would be drawn from the template’s prompt', () => {
    const ui = cut(
      [
        ...helperChain,
        node(24, 'CLIPTextEncode', ['the template’s sample prompt'], {
          inputs: [input('clip', 79)],
        }),
        node(23, 'ImageInvert', undefined, { inputs: [input('image', 76)] }),
        node(14, 'InstructPixToPixConditioning', undefined, {
          inputs: [
            input('positive', 80),
            input('negative', 81),
            input('vae', 82),
            input('pixels', 83),
          ],
        }),
      ],
      [
        ...helperLinks.filter((one) => one[0] !== 71),
        link(71, [24, 0], [21, 1]),
        link(79, [1, 1], [24, 0]),
        link(76, [22, 0], [23, 0]),
        link(80, [2, 0], [14, 0]),
        link(81, [3, 0], [14, 1]),
        link(82, [1, 2], [14, 2]),
        link(83, [23, 0], [14, 3]),
        link(33, [14, 0], [4, 1]),
        link(34, [14, 1], [4, 2]),
        link(35, [14, 2], [4, 3]),
      ],
      [33, 34, 35],
    );
    const converted = convertWorkflow(ui, nodeList);
    const bound = converted.ok ? bindGraph(converted.value, nodeList.specs) : undefined;
    expect(bound?.ok === false ? bound.refusals.map((one) => one.code) : []).toEqual([
      'two-samplers',
    ]);
  });

  it('are refused when each feeds an output on its own', () => {
    const ui = cut(
      [
        ...helperChain,
        node(25, 'ImageBatch', undefined, { inputs: [input('image1', 77), input('image2', 78)] }),
      ],
      [
        ...helperLinks,
        link(77, [6, 0], [25, 0]),
        link(78, [22, 0], [25, 1]),
        link(37, [25, 0], [7, 0]),
      ],
      [37],
    );
    const converted = convertWorkflow(ui, nodeList);
    const bound = converted.ok ? bindGraph(converted.value, nodeList.specs) : undefined;
    expect(bound?.ok === false ? bound.refusals.map((one) => one.code) : []).toEqual([
      'two-samplers',
    ]);
  });
});
