/**
 * Nodes the file saved differently from the engine's class, as the converter builds them over the whole node list: values past the
 * class's last widget, a painter's own widgets, a dynamic input group, a choice the engine does not list, an input the file leaves
 * out. Each is pinned by the graph the run-time build makes of it (`next-wave-kit.ts`).
 */
import { describe, expect, it } from 'vitest';

import { convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import { built, cut, graphWith, LOAD, nodeList, picture, sampler } from './next-wave-kit.ts';
import { input, link, node } from './testing.ts';

import type { ComfyGraph, ObjectInfoFixture } from '../../packages/contracts/src/index.ts';

/** An encoder of a dynamic input group: the clip, the vae, a picture, a prompt widget. */
const joy = (id: number, text: string, links: { clip: number; vae: number; image: number }) =>
  node(id, 'TextEncodeJoyImageEdit', [text], {
    inputs: [
      input('clip', links.clip),
      input('vae', links.vae),
      input('images.image0', links.image),
      input('images.image1', null),
      input('prompt', null, true),
    ],
  });

describe('a node the file saved differently from the class', () => {
  it('drops saved widget values past the class’s last widget, with a warning', () => {
    const ui = cut(
      [
        picture(10),
        node(9, 'GetImageSize', ['extra'], { inputs: [input('image', 52)] }),
        node(5, 'EmptyLatentImage', [1024, 1024, 1], {
          inputs: [input('width', 50, true), input('height', 51, true)],
        }),
      ],
      [link(50, [9, 0], [5, 0]), link(51, [9, 1], [5, 1]), link(52, [10, 0], [9, 0])],
    );
    const result = built(ui);
    expect(result.graph).toEqual(
      graphWith({
        '5': {
          class_type: 'EmptyLatentImage',
          inputs: { width: ['9', 0], height: ['9', 1], batch_size: 1 },
        },
        '9': { class_type: 'GetImageSize', inputs: { image: ['10', 0] } },
        '10': LOAD,
      }),
    );
    expect(result.warnings.map((one) => one.node)).toEqual(['9']);
    expect(result.issues).toEqual([]);
  });

  it('reads a painter by its own widgets: no upload slot, a colour widget', () => {
    const ui = cut(
      [
        node(10, 'Painter', ['painter/x.png [temp]', 1024, 1024, '#000000']),
        node(13, 'VAEEncode', undefined, { inputs: [input('pixels', 52), input('vae', 53)] }),
      ],
      [link(52, [10, 0], [13, 0]), link(53, [1, 2], [13, 1]), link(35, [13, 0], [4, 3])],
      [35],
    );
    const result = built(ui);
    expect(result.graph).toEqual(
      graphWith({
        '4': sampler({ latent_image: ['13', 0] }),
        '5': undefined,
        '10': {
          class_type: 'Painter',
          inputs: { mask: 'painter/x.png [temp]', width: 1024, height: 1024, bg_color: '#000000' },
        },
        '13': { class_type: 'VAEEncode', inputs: { pixels: ['10', 0], vae: ['1', 2] } },
      }),
    );
    expect(result.issues).toEqual([]);
  });

  it('reads a dynamic input group by the spec’s prefix (`images.image0`)', () => {
    const ui = cut(
      [
        joy(2, 'a positive prompt', { clip: 39, vae: 54, image: 56 }),
        joy(3, 'a negative prompt', { clip: 40, vae: 55, image: 57 }),
        picture(10),
      ],
      [
        link(54, [1, 2], [2, 1]),
        link(55, [1, 2], [3, 1]),
        link(56, [10, 0], [2, 2]),
        link(57, [10, 0], [3, 2]),
      ],
    );
    const encoded = (text: string): ComfyGraph[string] => ({
      class_type: 'TextEncodeJoyImageEdit',
      inputs: { clip: ['1', 1], vae: ['1', 2], 'images.image0': ['10', 0], prompt: text },
    });
    const result = built(ui);
    expect(result.graph).toEqual(
      graphWith({
        '2': encoded('a positive prompt'),
        '3': encoded('a negative prompt'),
        '10': LOAD,
      }),
    );
    expect(result.issues).toEqual([]);
  });

  it('takes the spec’s default for a choice the engine does not list, with a warning', () => {
    const ui = cut(
      [
        node(30, 'ModelAttentionBackend', ['comfy kitchen attention'], {
          inputs: [input('model', 60), input('attention', null, true)],
        }),
      ],
      [link(60, [1, 0], [30, 0]), link(38, [30, 0], [4, 0])],
      [38],
    );
    const result = built(ui);
    expect(result.graph).toEqual(
      graphWith({
        '4': sampler({ model: ['30', 0] }),
        '30': {
          class_type: 'ModelAttentionBackend',
          inputs: { model: ['1', 0], attention: 'pytorch attention' },
        },
      }),
    );
    expect(result.warnings.map((one) => one.node)).toEqual(['30']);
    expect(result.issues).toEqual([]);
  });

  it('takes the spec’s default for a required input the file leaves out, and refuses one with no default', () => {
    const specs = {
      ...nodeList.specs,
      Tinted: {
        input: {
          required: {
            image: ['IMAGE'],
            tone: ['STRING', { forceInput: true, default: 'warm' }],
            level: ['STRING', { forceInput: true }],
          },
        },
        output: ['IMAGE'],
      },
    } as ObjectInfoFixture['specs'];
    const fixture = { ...nodeList, classes: [...nodeList.classes, 'Tinted'], specs };
    const ui = (levelLinked: boolean) =>
      cut(
        [
          picture(10),
          node(11, 'Tinted', undefined, {
            inputs: [input('image', 52), ...(levelLinked ? [input('level', 54)] : [])],
          }),
          node(13, 'VAEEncode', undefined, { inputs: [input('pixels', 53), input('vae', 55)] }),
          node(14, 'PrimitiveString', ['high']),
        ],
        [
          link(52, [10, 0], [11, 0]),
          link(53, [11, 0], [13, 0]),
          link(54, [14, 0], [11, 2]),
          link(55, [1, 2], [13, 1]),
          link(35, [13, 0], [4, 3]),
        ],
        [35],
      );
    const refused = convertWorkflow(ui(false), fixture);
    expect(
      refused.ok ? [] : refused.refusals.map((one) => `${one.code} ${one.node ?? ''}`),
    ).toEqual(['missing-input 11']);
    const filled = convertWorkflow(ui(true), fixture);
    expect(filled.ok ? filled.value.graph['11']?.inputs : undefined).toEqual({
      image: ['10', 0],
      level: 'high',
      tone: 'warm',
    });
  });
});
