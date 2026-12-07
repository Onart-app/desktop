import { describe, expect, it } from 'vitest';

import { canonicalGraph, parseStored, TemplateEntrySchema } from '@onart/contracts';
import { toyEntry } from './fixtures/toy.ts';

const parse = (entry: unknown) => TemplateEntrySchema.safeParse(entry);
const messages = (entry: unknown): string[] => {
  const result = parse(entry);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('TemplateEntrySchema', () => {
  const base = JSON.parse(JSON.stringify(toyEntry())) as ReturnType<typeof toyEntry>;

  it('accepts the toy entry', () => {
    expect(parse(base).success).toBe(true);
  });

  it('refuses a manifest that is not a template catalog entry', () => {
    const adapter = {
      ...base,
      manifest: {
        ...base.manifest,
        catalog: { ...base.manifest.catalog, source: 'adapter', template: undefined },
      },
    };
    expect(messages(adapter)).toContain('manifest.catalog.source must be "template" or "local"');
    const bare = { ...base, manifest: { ...base.manifest, catalog: undefined } };
    expect(messages(bare)).toContain('manifest.catalog.source must be "template" or "local"');
  });

  it('refuses a binding on an input the graph does not have', () => {
    const entry = { ...base, bindings: { ...base.bindings, steps: { node: '12', input: 'nope' } } };
    expect(messages(entry)).toContain('bindings.steps: node 12 has no input nope');
    const missing = {
      ...base,
      bindings: { ...base.bindings, size: [{ node: '99', width: 'width', height: 'height' }] },
    };
    expect(messages(missing)).toContain('bindings.width: node 99 has no input width');
  });

  it('refuses a binding on a linked input and two bindings on one input', () => {
    const { steps } = base.bindings;
    if (steps === undefined) {
      throw new Error('toy binds no steps');
    }
    const graph = structuredClone(base.graph);
    const node = graph[steps.node];
    if (node === undefined) {
      throw new Error('toy has no steps node');
    }
    node.inputs[steps.input] = ['1', 0];
    expect(messages({ ...base, graph })).toContain(
      `bindings.steps: input ${steps.input} of node ${steps.node} is a link, not a value`,
    );
    const twice = { ...base, bindings: { ...base.bindings, cfg: steps } };
    expect(messages(twice).join()).toMatch(/bindings\.cfg and bindings\.steps are the same input/);
  });

  it('refuses an output that is not a SaveImage or PreviewImage', () => {
    expect(messages({ ...base, bindings: { ...base.bindings, output: '14' } })).toContain(
      'bindings.output 14 is not a SaveImage or PreviewImage node',
    );
  });

  it('wants one file slot per source role', () => {
    const files = { diffusion: base.bindings.files.diffusion };
    expect(messages({ ...base, bindings: { ...base.bindings, files } }).join()).toMatch(
      /one slot per source role/,
    );
  });

  it('refuses a node id that is not a flattened UI id and a malformed graph hash', () => {
    expect(parse({ ...base, graphSha256: 'abc' }).success).toBe(false);
    expect(
      parse({ ...base, graph: { ...base.graph, 'x:1': { class_type: 'A', inputs: {} } } }).success,
    ).toBe(false);
  });

  it('refuses an unknown key of an authored entry, and reads it from a stored one with the key ignored', () => {
    const newer = { ...base, extra: 1, manifest: { ...base.manifest, extra: 1 } };
    expect(parse(newer).success).toBe(false);
    const stored = parseStored(TemplateEntrySchema, newer);
    expect(stored.success).toBe(true);
    expect(stored.data).toEqual(base);
    expect([...stored.ignored].sort()).toEqual(['extra', 'manifest.extra']);
  });
});

describe('canonicalGraph', () => {
  it('orders nodes by their numeric segments and inputs by name, so equal graphs print equal', () => {
    const a = {
      '57:3': { class_type: 'B', inputs: { z: 1, a: ['9', 0] as const } },
      '9': { class_type: 'A', inputs: {} },
    };
    const b = {
      '9': { class_type: 'A', inputs: {} },
      '57:3': { class_type: 'B', inputs: { a: ['9', 0] as const, z: 1 } },
    };
    expect(canonicalGraph(a)).toBe(canonicalGraph(b));
    expect(canonicalGraph(a)).toBe(
      '{"9":{"class_type":"A","inputs":{}},"57:3":{"class_type":"B","inputs":{"a":["9",0],"z":1}}}',
    );
  });

  it('puts 57:3 after 57 and 9 before 57', () => {
    const graph = {
      '57:3': { class_type: 'C', inputs: {} },
      '57': { class_type: 'B', inputs: {} },
      '9': { class_type: 'A', inputs: {} },
    };
    expect(Object.keys(JSON.parse(canonicalGraph(graph)) as object)).toEqual(['9', '57', '57:3']);
  });
});
