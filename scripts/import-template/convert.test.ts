import { describe, expect, it } from 'vitest';

import { convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import {
  input,
  link,
  loadFixture,
  model,
  node,
  simpleT2i,
  sublink,
  subgraph,
  workflow,
} from './testing.ts';

import type { ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type { UiNode, UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';

const fixture = loadFixture();

/** A value that must be there. */
function only<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('expected a value');
  }
  return value;
}

/** The converted graph, or a failure listing the refusals. */
function convert(ui: UiWorkflow, over: ObjectInfoFixture = fixture) {
  const result = convertWorkflow(ui, over);
  if (!result.ok) {
    throw new Error(result.refusals.map((r) => `${r.code} ${r.node ?? ''}`).join('; '));
  }
  return result.value;
}

/** The refusal codes, with the node ids they were found on. */
function refusals(ui: UiWorkflow, over: ObjectInfoFixture = fixture): string[] {
  const result = convertWorkflow(ui, over);
  return result.ok
    ? []
    : result.refusals.map((r) => `${r.code}${r.node === undefined ? '' : ` ${r.node}`}`);
}

/** The simple workflow with one node replaced. */
function withNode(id: number, replace: (n: UiNode) => UiNode): UiWorkflow {
  const base = simpleT2i();
  return { ...base, nodes: (base.nodes ?? []).map((one) => (one.id === id ? replace(one) : one)) };
}

describe('the save node', () => {
  it('converts SaveImageAdvanced to a SaveImage that keeps the prefix, since a job takes one PNG', () => {
    const { graph } = convert(
      withNode(7, (one) => ({
        ...one,
        type: 'SaveImageAdvanced',
        widgets_values: ['out', 'png', '8-bit', 'sRGB'],
      })),
    );
    expect(graph['7']).toEqual({
      class_type: 'SaveImage',
      inputs: { images: ['6', 0], filename_prefix: 'out' },
    });
  });
});

describe('widgets and links', () => {
  it('names the widget values by the class order and skips the control slot after the seed', () => {
    const { graph, models } = convert(simpleT2i());
    expect(graph['4']).toEqual({
      class_type: 'KSampler',
      inputs: {
        model: ['1', 0],
        seed: 123,
        steps: 25,
        cfg: 7,
        sampler_name: 'dpmpp_2m',
        scheduler: 'karras',
        positive: ['2', 0],
        negative: ['3', 0],
        latent_image: ['5', 0],
        denoise: 1,
      },
    });
    expect(graph['5']?.inputs).toEqual({ width: 1024, height: 1024, batch_size: 1 });
    expect(graph['7']?.inputs).toEqual({ images: ['6', 0], filename_prefix: 'out' });
    expect(models['1']).toEqual([
      expect.objectContaining({ name: 'base.safetensors', directory: 'checkpoints' }),
    ]);
  });

  it('drops Note and MarkdownNote and orders ids by their numeric segments', () => {
    const { graph } = convert(simpleT2i());
    expect(Object.keys(graph)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });

  it('gives the control slot to noise_seed too, and none to a plain INT', () => {
    const ui = workflow(
      [
        node(1, 'RandomNoise', [42, 'fixed']),
        node(2, 'EmptyLatentImage', [512, 768, 2]),
        node(3, 'SaveImage', ['out'], { inputs: [input('images', 90)] }),
        node(4, 'SaveImage', ['out'], { inputs: [input('images', 91)] }),
      ],
      [link(90, [1, 0], [3, 0]), link(91, [2, 0], [4, 0])],
    );
    const { graph } = convert(ui);
    expect(graph['1']?.inputs).toEqual({ noise_seed: 42 });
    expect(graph['2']?.inputs).toEqual({ width: 512, height: 768, batch_size: 2 });
  });

  it('reads a linked widget from the link and still advances past its saved value', () => {
    const ui = withNode(4, (n) => ({
      ...n,
      inputs: [...(n.inputs ?? []), input('steps', 90, true)],
    }));
    const withLink = { ...ui, links: [...(ui.links ?? []), link(90, [5, 0], [4, 2])] };
    const { graph } = convert(withLink);
    expect(graph['4']?.inputs.steps).toEqual(['5', 0]);
    expect(graph['4']?.inputs.cfg).toBe(7);
  });

  it('takes an unlinked widget entry of a modern file from widgets_values', () => {
    const ui = withNode(2, (n) => ({
      ...n,
      inputs: [...(n.inputs ?? []), input('text', null, true)],
    }));
    expect(convert(ui).graph['2']?.inputs.text).toBe('a positive prompt');
  });
});

describe('subgraphs', () => {
  const SG = 'sg-1';
  /** A subgraph instance (id 57) wrapping a decode of the outer latent; the prompt and steps are promoted widgets. */
  function nested(outer: { latentLinked: boolean; widgets?: unknown[] }): UiWorkflow {
    const inner = [
      node(30, 'CheckpointLoaderSimple', ['inner.safetensors'], {
        models: [model('inner.safetensors', 'checkpoints')],
      }),
      node(27, 'CLIPTextEncode', ['inner prompt'], {
        inputs: [input('clip', 2), input('text', 3, true)],
      }),
      node(28, 'EmptyLatentImage', [640, 480, 1]),
      node(3, 'KSampler', [9, 'fixed', 12, 3, 'euler', 'simple', 1], {
        inputs: [
          input('model', 4),
          input('positive', 5),
          input('negative', 5),
          input('latent_image', 6, true),
          input('steps', 7, true),
        ],
      }),
      node(8, 'VAEDecode', undefined, { inputs: [input('samples', 8), input('vae', 9)] }),
    ];
    const links = [
      sublink(2, [30, 1], [27, 0]),
      sublink(3, [-10, 0], [27, 1]),
      sublink(4, [30, 0], [3, 0]),
      sublink(5, [27, 0], [3, 1]),
      outer.latentLinked ? sublink(6, [-10, 1], [3, 3]) : sublink(6, [28, 0], [3, 3]),
      sublink(7, [-10, 2], [3, 2]),
      sublink(8, [3, 0], [8, 0]),
      sublink(9, [30, 2], [8, 1]),
      sublink(10, [8, 0], [-20, 0]),
    ];
    const definition = subgraph(
      SG,
      { inputs: ['text', 'latent', 'steps'], outputs: ['IMAGE'] },
      inner,
      links,
    );
    const top = [
      node(57, SG, outer.widgets ?? [], {
        inputs: outer.latentLinked ? [input('latent', 20)] : [input('text', null, true)],
      }),
      node(9, 'SaveImage', ['out'], { inputs: [input('images', 21)] }),
      ...(outer.latentLinked ? [node(5, 'EmptyLatentImage', [1024, 1024, 1])] : []),
    ];
    const topLinks = [
      link(21, [57, 0], [9, 0]),
      ...(outer.latentLinked ? [link(20, [5, 0], [57, 0])] : []),
    ];
    return workflow(top, topLinks, { definitions: { subgraphs: [definition] } });
  }

  it('flattens one level with ids <outer>:<inner> and reads promoted widgets from the inner nodes', () => {
    const { graph, models } = convert(nested({ latentLinked: false }));
    expect(Object.keys(graph)).toEqual(['9', '57:3', '57:8', '57:27', '57:28', '57:30']);
    expect(graph['57:27']?.inputs.text).toBe('inner prompt');
    expect(graph['57:3']?.inputs.steps).toBe(12);
    expect(graph['57:3']?.inputs.latent_image).toEqual(['57:28', 0]);
    expect(models['57:30']).toHaveLength(1);
  });

  it('resolves a subgraph output to the inner node that feeds it', () => {
    const { graph } = convert(nested({ latentLinked: false }));
    expect(graph['9']?.inputs.images).toEqual(['57:8', 0]);
  });

  it('maps a link from the subgraph input node to the outer node link of the same name', () => {
    const { graph } = convert(nested({ latentLinked: true }));
    expect(graph['57:3']?.inputs.latent_image).toEqual(['5', 0]);
    expect(graph['5']?.class_type).toBe('EmptyLatentImage');
  });

  /** `nested` with the types its subgraph inputs carry, so the node's saved values have widget inputs to belong to. */
  function typed(ui: UiWorkflow): UiWorkflow {
    const sg = only(ui.definitions?.subgraphs?.[0]);
    const types = ['STRING', 'LATENT', 'INT'];
    const inputs = (sg.inputs ?? []).map((one, at) => ({ ...one, type: types[at] ?? 'INT' }));
    return { ...ui, definitions: { subgraphs: [{ ...sg, inputs }] } };
  }

  it('takes the values the subgraph node saved for its widget inputs over the inner nodes’ own', () => {
    const { graph } = convert(
      typed(nested({ latentLinked: false, widgets: ['from the node', 30] })),
    );
    expect(graph['57:27']?.inputs.text).toBe('from the node');
    expect(graph['57:3']?.inputs.steps).toBe(30);
  });

  it('flattens a subgraph inside another one with ids <outer>:<middle>:<inner>', () => {
    const ui = nested({ latentLinked: false });
    const sg = only(ui.definitions?.subgraphs?.[0]);
    const latent = subgraph(
      'sg-2',
      { inputs: [], outputs: ['LATENT'] },
      [node(5, 'EmptyLatentImage', [256, 256, 1])],
      [sublink(1, [5, 0], [-20, 0])],
    );
    const wrapped = {
      ...sg,
      nodes: (sg.nodes ?? []).map((n) => (n.id === 28 ? node(28, 'sg-2') : n)),
    };
    const { graph } = convert({ ...ui, definitions: { subgraphs: [wrapped, latent] } });
    expect(graph['57:28:5']?.class_type).toBe('EmptyLatentImage');
    expect(graph['57:3']?.inputs.latent_image).toEqual(['57:28:5', 0]);
  });

  it('refuses a subgraph node that saved values its widget inputs do not fit', () => {
    expect(refusals(nested({ latentLinked: false, widgets: ['x'] }))).toEqual([
      'promoted-values 57',
    ]);
  });

  it('refuses a subgraph output fed straight from the subgraph input', () => {
    const ui = nested({ latentLinked: true });
    const sg = only(ui.definitions?.subgraphs?.[0]);
    const broken = {
      ...sg,
      links: [...(sg.links ?? []).slice(0, -1), sublink(10, [-10, 0], [-20, 0])],
    };
    expect(refusals({ ...ui, definitions: { subgraphs: [broken] } })).toEqual(['passthrough']);
  });

  it('refuses a subgraph that contains itself', () => {
    const outer = nested({ latentLinked: false });
    const sg = only(outer.definitions?.subgraphs?.[0]);
    const withInner = {
      ...sg,
      nodes: [...(sg.nodes ?? []), node(99, SG)],
      links: [...(sg.links ?? []).slice(0, -1), sublink(10, [99, 0], [-20, 0])],
    };
    expect(refusals({ ...outer, definitions: { subgraphs: [withInner] } })).toEqual([
      'nested-subgraph 57:99',
    ]);
  });

  it('refuses a muted subgraph node a live path reads, and a bypassed one that gives its consumer nothing', () => {
    const ui = nested({ latentLinked: false });
    const as = (mode: number) => ({
      ...ui,
      nodes: (ui.nodes ?? []).map((n) => (n.id === 57 ? { ...n, mode } : n)),
    });
    expect(refusals(as(2))).toContain('muted 57');
    expect(refusals(as(4))).toEqual(['bypassed-required 9']);
  });
});

describe('a Reroute', () => {
  it('is a relay: the link goes to the node behind it, and the relay is not in the graph', () => {
    const base = simpleT2i();
    const ui = {
      ...base,
      nodes: [...(base.nodes ?? []), node(9, 'Reroute', undefined, { inputs: [input('', 50)] })],
      links: [
        ...(base.links ?? []).filter((one) => !(Array.isArray(one) && one[0] === 35)),
        link(50, [5, 0], [9, 0]),
        link(35, [9, 0], [4, 3]),
      ],
    };
    const { graph } = convert(ui);
    expect(graph['4']?.inputs.latent_image).toEqual(['5', 0]);
    expect(graph['9']).toBeUndefined();
  });
});

describe('refusals', () => {
  it.each([
    [
      'a constant that feeds a socket',
      () => withNode(5, (n) => ({ ...n, type: 'PrimitiveNode' })),
      'bad-value 4',
    ],
    [
      'a Reroute with nothing connected',
      () => withNode(5, (n) => ({ ...n, type: 'Reroute' })),
      'missing-input 5',
    ],
    ['a muted node', () => withNode(5, (n) => ({ ...n, mode: 2 })), 'muted 5'],
    [
      'a bypassed node that is all a required input has',
      () => withNode(5, (n) => ({ ...n, mode: 4 })),
      'bypassed-required 4',
    ],
    [
      'a class the engine lacks',
      () => withNode(5, (n) => ({ ...n, type: 'NotInThisEngine' })),
      'unknown-class 5',
    ],
    [
      'a class outside the allow-list',
      () => withNode(5, (n) => ({ ...n, type: 'ImageInvert' })),
      'class-not-allowed 5',
    ],
  ])('refuses %s', (_name, make, expected) => {
    expect(refusals(make())).toContain(expected);
  });

  it.each([
    [
      'object widgets',
      () => withNode(5, (n) => ({ ...n, widgets_values: { width: 1 } })),
      'object-widgets 5',
    ],
    [
      'a widget removed mid-class (too few values)',
      () => withNode(4, (n) => ({ ...n, widgets_values: [123, 'fixed', 25, 7, 'dpmpp_2m'] })),
      'widget-count 4',
    ],
    [
      'an input the class lacks',
      () => withNode(5, (n) => ({ ...n, inputs: [input('wat', 1)] })),
      'unknown-input 5',
    ],
    [
      'a required socket with no link',
      () =>
        withNode(4, (n) => ({ ...n, inputs: (n.inputs ?? []).filter((i) => i.name !== 'model') })),
      'missing-input 4',
    ],
    [
      'a widget that is not a plain value',
      () => withNode(2, (n) => ({ ...n, widgets_values: [{ a: 1 }] })),
      'bad-value 2',
    ],
  ])('refuses %s', (_name, make, expected) => {
    expect(refusals(make())).toContain(expected);
  });

  it('refuses a link that does not exist', () => {
    const ui = simpleT2i();
    expect(
      refusals({
        ...ui,
        links: (ui.links ?? []).filter((l) => (l as unknown as number[])[0] !== 38),
      }),
    ).toContain('broken-link');
  });

  it('refuses a paid partner API class', () => {
    const api = { ...fixture, apiNodes: ['EmptyLatentImage'] };
    expect(refusals(simpleT2i(), api)).toEqual(['api-node 5']);
  });

  it('refuses legacy group nodes only when some are defined', () => {
    expect(refusals({ ...simpleT2i(), extra: { groupNodes: {} } })).toEqual([]);
    expect(refusals({ ...simpleT2i(), extra: { groupNodes: { mine: {} } } })).toEqual([
      'group-nodes',
    ]);
  });

  it('collects every refusal, not only the first', () => {
    const ui = withNode(5, (n) => ({ ...n, mode: 2 }));
    const both = {
      ...ui,
      nodes: (ui.nodes ?? []).map((n) => (n.id === 3 ? { ...n, mode: 4 } : n)),
    };
    expect(refusals(both)).toEqual(['bypassed-required 4', 'muted 5']);
  });
});
