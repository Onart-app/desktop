import { describe, expect, it } from 'vitest';

import { FOLDERS } from '../../packages/core/src/template-catalog/domain/fold.ts';
import { convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import { input, link, loadFixture, node, simpleT2i, workflow } from './testing.ts';

import type { ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type { UiNode, UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';

const fixture = loadFixture();

const sides = (values: Record<string, string>) => new Map(Object.entries(values));

/** The converted graph, or a failure listing the refusals. */
function convert(ui: UiWorkflow, over: ObjectInfoFixture = fixture) {
  const result = convertWorkflow(ui, over);
  if (!result.ok) {
    throw new Error(result.refusals.map((r) => `${r.code} ${r.node ?? ''}`).join('; '));
  }
  return result.value;
}

/** The simple workflow plus nodes and links, with one existing node changed on the way. */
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

/** The KSampler with one more widget-turned-socket input, linked. */
const socket = (name: string, linkId: number) => (n: UiNode) => ({
  ...n,
  inputs: [...(n.inputs ?? []), input(name, linkId, true)],
});

describe('the live output cone and what is folded away', () => {
  it('converts only what the output reaches: a node of a class the engine lacks off the path is never looked at', () => {
    const ui = extended({ nodes: [node(20, 'NotInThisEngine', [1])], links: [] });
    expect(Object.keys(convert(ui).graph)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('replaces a link from a constant node by its value, and the node is not in the graph', () => {
    const ui = extended(
      {
        nodes: [node(20, 'PrimitiveNode', [30, 'fixed']), node(21, 'PrimitiveInt', [8, 'fixed'])],
        links: [link(90, [20, 0], [4, 2]), link(91, [21, 0], [4, 3])],
      },
      { 4: (n) => socket('cfg', 91)(socket('steps', 90)(n)) },
    );
    const { graph } = convert(ui);
    expect(graph['4']?.inputs).toMatchObject({ steps: 30, cfg: 8 });
    expect(Object.keys(graph)).not.toContain('20');
    expect(Object.keys(graph)).not.toContain('21');
  });

  it('takes the branch of a switch whose condition is a constant, and never converts the other', () => {
    const ui = extended(
      {
        nodes: [
          node(20, 'PrimitiveInt', [8, 'fixed']),
          node(21, 'NotInThisEngine', [1]),
          node(22, 'ComfySwitchNode', [true], {
            inputs: [input('on_false', 92), input('on_true', 91), input('switch', null, true)],
          }),
        ],
        links: [link(91, [20, 0], [22, 1]), link(92, [21, 0], [22, 0]), link(90, [22, 0], [4, 2])],
      },
      { 4: socket('steps', 90) },
    );
    const { graph } = convert(ui);
    expect(graph['4']?.inputs.steps).toBe(8);
    expect(Object.keys(graph)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('passes a bypassed node through: the input of its output type feeds what the node fed', () => {
    const ui = extended(
      {
        nodes: [
          {
            ...node(20, 'ModelSamplingSD3', [3], { mode: 4, inputs: [input('model', 90)] }),
            inputs: [{ name: 'model', link: 90, type: 'MODEL' }],
          },
        ],
        links: [link(90, [1, 0], [20, 0]), link(91, [20, 0], [4, 0])],
      },
      {
        4: (n) => ({
          ...n,
          inputs: (n.inputs ?? []).map((i) => (i.name === 'model' ? { ...i, link: 91 } : i)),
        }),
      },
    );
    const { graph } = convert(ui);
    expect(graph['4']?.inputs.model).toEqual(['1', 0]);
    expect(Object.keys(graph)).not.toContain('20');
  });

  it('reads the control slot of an input whose spec names its default as a string', () => {
    const counter: ObjectInfoFixture = {
      ...fixture,
      classes: [...fixture.classes, 'Counter'],
      specs: {
        ...fixture.specs,
        Counter: {
          input: {
            required: { start: ['INT', { control_after_generate: 'fixed' }], size: ['INT', {}] },
          },
          output: ['INT'],
        },
      },
    };
    const ui = workflow(
      [
        node(1, 'Counter', [5, 'fixed', 9]),
        node(2, 'SaveImage', ['out'], { inputs: [input('images', 90)] }),
      ],
      [link(90, [1, 0], [2, 0])],
    );
    expect(convert(ui, counter).graph['1']?.inputs).toEqual({ start: 5, size: 9 });
  });

  it('evaluates ResolutionSelector into the latent size and keeps the string nodes before a text encoder', () => {
    const ui = extended(
      {
        nodes: [
          node(20, 'ResolutionSelector', ['16:9 (Widescreen)', 1, 16]),
          node(21, 'StringConcatenate', ['a cat', 'in a hat', ', ']),
          node(22, 'StringReplace', ['', '{x}', '$&'], { inputs: [input('string', 92, true)] }),
        ],
        links: [
          link(90, [20, 0], [5, 0]),
          link(91, [20, 1], [5, 1]),
          link(92, [21, 0], [22, 0]),
          link(93, [22, 0], [2, 1]),
        ],
      },
      {
        5: (n) => socket('height', 91)(socket('width', 90)(n)),
        2: socket('text', 93),
      },
    );
    const { graph } = convert(ui);
    expect(graph['5']?.inputs).toMatchObject({ width: 1360, height: 768 });
    expect(graph['2']?.inputs.text).toEqual(['22', 0]);
    expect(graph['22']?.inputs).toMatchObject({ string: ['21', 0], find: '{x}', replace: '$&' });
    expect(graph['21']?.inputs).toMatchObject({ string_a: 'a cat', string_b: 'in a hat' });
  });

  it('joins strings into the value when they feed an input a prompt does not reach through', () => {
    const concat = sides({ string_a: 'a cat', string_b: 'in a hat', delimiter: ', ' });
    expect(FOLDERS.StringConcatenate?.(concat, 0)).toBe('a cat, in a hat');
    const replace = sides({ string: 'a {x} b', find: '{x}', replace: '$&' });
    expect(FOLDERS.StringReplace?.(replace, 0)).toBe('a $& b');
  });
});
