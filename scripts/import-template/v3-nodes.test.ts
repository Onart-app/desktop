import { describe, expect, it } from 'vitest';

import { bindGraph, convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import { input, link, loadFixture, node, simpleT2i } from './testing.ts';

import type { ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type { UiNode, UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';

type Spec = ObjectInfoFixture['specs'][string];

/** The engine's own specs (`/object_info`, trimmed) of the classes the committed fixture has no spec for. */
const EXTRA: Record<string, Spec> = {
  PreviewAny: { input: { required: { source: ['*', {}] } }, output: ['STRING'] },
  TextGenerate: {
    input: {
      required: {
        clip: ['CLIP', {}],
        prompt: ['STRING', { default: '', multiline: true }],
        max_length: ['INT', { default: 512 }],
        sampling_mode: [
          'COMFY_DYNAMICCOMBO_V3',
          {
            options: [
              {
                key: 'on',
                inputs: {
                  required: {
                    temperature: ['FLOAT', { default: 0.7 }],
                    seed: ['INT', { default: 0 }],
                  },
                  optional: { presence_penalty: ['FLOAT', { default: 0 }] },
                },
              },
              { key: 'off', inputs: { required: {} } },
            ],
          },
        ],
      },
      optional: { thinking: ['BOOLEAN', { default: false }] },
    },
    output: ['STRING'],
  },
  ChromaRadianceOptions: {
    input: {
      required: {
        model: ['MODEL', {}],
        preserve_wrapper: ['BOOLEAN', { default: true }],
        nerf_tile_size: ['INT', { default: -1 }],
        force_sequential_txt_ids: ['BOOLEAN', { default: false }],
      },
    },
    output: ['MODEL'],
  },
};

const fixture: ObjectInfoFixture = (() => {
  const base = loadFixture();
  return {
    ...base,
    classes: [...base.classes, ...Object.keys(EXTRA)],
    specs: { ...base.specs, ...EXTRA },
  };
})();

/** The simple workflow with nodes and links added, and some of its nodes changed. */
function extended(
  more: { nodes: UiNode[]; links: ReturnType<typeof link>[] },
  change: Record<number, (n: UiNode) => UiNode> = {},
): UiWorkflow {
  const base = simpleT2i();
  return {
    ...base,
    nodes: [...(base.nodes ?? []).map((n) => change[n.id]?.(n) ?? n), ...more.nodes],
    links: [...(base.links ?? []), ...more.links],
  };
}

/** One more linked widget input on a node. */
const socket = (name: string, linkId: number) => (n: UiNode) => ({
  ...n,
  inputs: [...(n.inputs ?? []), input(name, linkId, true)],
});

function convert(ui: UiWorkflow) {
  const result = convertWorkflow(ui, fixture);
  if (!result.ok) {
    throw new Error(
      result.refusals.map((r) => `${r.code} ${r.node ?? ''} ${r.message}`).join('; '),
    );
  }
  return result.value;
}

describe('calculators folded to their value', () => {
  it('evaluates a math expression over its constants into the latent width', () => {
    const ui = extended(
      {
        nodes: [
          node(20, 'PrimitiveInt', [1000, 'fixed']),
          node(21, 'ComfyMathExpression', ['max(((a + 15) // 16) * 16, 256)'], {
            inputs: [input('values.a', 90), input('values.b', null)],
          }),
        ],
        links: [link(90, [20, 0], [21, 0]), link(91, [21, 1], [5, 0])],
      },
      { 5: socket('width', 91) },
    );
    const { graph } = convert(ui);
    expect(graph['5']?.inputs.width).toBe(1008);
    expect(Object.keys(graph)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('reads a preset from a combo, a JSON text and a number conversion into the steps', () => {
    const ui = extended(
      {
        nodes: [
          node(20, 'CustomCombo', ['Turbo', 2, 'Quality', 'Default', 'Turbo'], {
            inputs: [input('choice', null, true)],
          }),
          node(21, 'JsonExtractString', ['{"Turbo": 12, "Default": 20}', ''], {
            inputs: [input('key', 90, true)],
          }),
          node(22, 'ComfyNumberConvert', [], { inputs: [input('value', 91)] }),
        ],
        links: [link(90, [20, 0], [21, 1]), link(91, [21, 0], [22, 0]), link(92, [22, 1], [4, 2])],
      },
      { 4: socket('steps', 92) },
    );
    expect(convert(ui).graph['4']?.inputs.steps).toBe(12);
  });
});

describe('the V3 inputs of the engine', () => {
  /** A text generator rewriting the prompt, fed by a string node, with a preview between it and the encoder. */
  const generated = (values: unknown[]): UiWorkflow =>
    extended(
      {
        nodes: [
          node(20, 'PreviewAny', [], { inputs: [input('source', 90)] }),
          node(21, 'TextGenerate', values, {
            inputs: [input('clip', 91), input('prompt', 92, true)],
          }),
          node(22, 'StringConcatenate', ['You expand prompts. ', 'a fox', ''], {
            inputs: [],
          }),
        ],
        links: [
          link(90, [21, 0], [20, 0]),
          link(91, [1, 1], [21, 0]),
          link(92, [22, 0], [21, 1]),
          link(93, [20, 0], [2, 1]),
        ],
      },
      { 2: socket('text', 93) },
    );

  it('names the inputs of the chosen option after the combo and passes a preview through', () => {
    const { graph } = convert(generated(['', 128, 'on', 0.5, 7, 0.1, false]));
    expect(graph['2']?.inputs.text).toEqual(['21', 0]);
    expect(graph['21']?.inputs).toMatchObject({
      max_length: 128,
      sampling_mode: 'on',
      'sampling_mode.temperature': 0.5,
      'sampling_mode.seed': 7,
      'sampling_mode.presence_penalty': 0.1,
      thinking: false,
    });
    expect(graph['20']).toBeUndefined();
  });

  it('takes no inputs from an option that was not chosen', () => {
    const { graph } = convert(generated(['', 128, 'off', false]));
    expect(Object.keys(graph['21']?.inputs ?? {})).not.toContain('sampling_mode.temperature');
    expect(graph['21']?.inputs.thinking).toBe(false);
  });

  it('keeps the string node before the generator and binds the prompt where the template types it', () => {
    const converted = convert(generated(['', 128, 'on', 0.5, 7, 0.1, false]));
    expect(converted.graph['22']?.inputs).toMatchObject({ string_a: 'You expand prompts. ' });
    const bound = bindGraph(converted);
    expect(bound.ok && bound.value.bindings.positive).toEqual({ node: '22', input: 'string_b' });
  });

  it('fills a required widget the template predates with the default of the engine', () => {
    const ui = extended(
      {
        nodes: [node(20, 'ChromaRadianceOptions', [true, -1], { inputs: [input('model', 90)] })],
        links: [link(90, [1, 0], [20, 0]), link(91, [20, 0], [4, 0])],
      },
      {
        4: (n) => ({
          ...n,
          inputs: (n.inputs ?? []).map((i) => (i.name === 'model' ? { ...i, link: 91 } : i)),
        }),
      },
    );
    expect(convert(ui).graph['20']?.inputs).toEqual({
      model: ['1', 0],
      preserve_wrapper: true,
      nerf_tile_size: -1,
      force_sequential_txt_ids: false,
    });
  });
});

describe('the text around the prompt', () => {
  /** A text encoder fed by a concatenation of two constants, the first one titled `first`, the second `second`. */
  const joined = (first: string, second: string): UiWorkflow => {
    const titled = (id: number, title: string, text: string): UiNode => ({
      ...node(id, 'PrimitiveString', [text]),
      title,
    });
    return extended(
      {
        nodes: [
          titled(20, first, 'cat'),
          titled(21, second, 'in the style of gummy candy'),
          node(22, 'StringConcatenate', ['', '', ', '], {
            inputs: [input('string_a', 90), input('string_b', 91)],
          }),
        ],
        links: [link(90, [20, 0], [22, 0]), link(91, [21, 0], [22, 1]), link(92, [22, 0], [2, 1])],
      },
      { 2: socket('text', 92) },
    );
  };
  const slot = (ui: UiWorkflow) => {
    const bound = bindGraph(convert(ui));
    return bound.ok ? bound.value.bindings.positive : undefined;
  };

  it('keeps the fixed words in the graph and binds the side the template titles as the prompt', () => {
    const ui = joined('String (Prompt)', 'String (Style Words)');
    expect(convert(ui).graph['22']?.inputs).toMatchObject({
      string_b: 'in the style of gummy candy',
    });
    expect(slot(ui)).toEqual({ node: '22', input: 'string_a' });
    expect(slot(joined('String (Trigger Word)', 'String (Prompt)'))).toEqual({
      node: '22',
      input: 'string_b',
    });
  });

  it('binds the second side when the template does not tell the sides apart', () => {
    expect(slot(joined('String', 'String'))).toEqual({ node: '22', input: 'string_b' });
  });
});
