import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { buildCatalog, ENGINE_UPDATE } from '../../packages/core/src/template-catalog/index.ts';
import {
  fakeRepo,
  fakeRepoLookup,
} from '../../packages/core/src/template-catalog/testing/index.ts';
import { input, link, loadFixture, model, node, simpleT2i, workflow } from './testing.ts';

import type { ObjectInfoFixture, TemplateEntry } from '../../packages/contracts/src/index.ts';
import type {
  CatalogBuildDeps,
  CatalogOverlay,
  UiWorkflow,
} from '../../packages/core/src/template-catalog/index.ts';

/** The engine's whole node list, as a build must be given it: with the small fixture's own readings and the picture loader these workflows use. */
const fixture: ObjectInfoFixture = (() => {
  const base = loadFixture();
  const whole = JSON.parse(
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
  return {
    ...base,
    classes: [...new Set([...whole.classes, ...base.classes, 'LoraLoaderModelOnly', 'LoadImage'])],
    specs: {
      ...whole.specs,
      ...base.specs,
      LoraLoaderModelOnly: {
        input: {
          required: {
            model: ['MODEL'],
            lora_name: [[]],
            strength_model: ['FLOAT', { min: -100, max: 100 }],
          },
        },
        output: ['MODEL'],
      },
      LoadImage: { input: { required: { image: [['x.png']] } }, output: ['IMAGE', 'MASK'] },
    },
  };
})();

/** The simple workflow with its output node replaced. */
const withOutput = (type: string, widgets: unknown[]): UiWorkflow => {
  const base = simpleT2i();
  return {
    ...base,
    nodes: (base.nodes ?? []).map((one) =>
      one.id === 7 ? node(7, type, widgets, { inputs: [input('images', 37)] }) : one,
    ),
  };
};

/** The simple workflow with a LoRA loader between the checkpoint and the sampler. */
function withLora(): UiWorkflow {
  const base = simpleT2i();
  const lora = node(9, 'LoraLoaderModelOnly', ['style.safetensors', 1], {
    inputs: [input('model', 38)],
    models: [model('style.safetensors', 'loras', 'owner/style')],
  });
  const sampler = (base.nodes ?? []).map((one) =>
    one.id === 4
      ? {
          ...one,
          inputs: (one.inputs ?? []).map((one) =>
            one.name === 'model' ? input('model', 51) : one,
          ),
        }
      : one,
  );
  return workflow(
    [...sampler, lora],
    [
      ...(base.links as readonly (readonly [number, ...unknown[]])[]).filter(
        (one) => one[0] !== 38,
      ),
      link(38, [1, 0], [9, 0]),
      link(51, [9, 0], [4, 0]),
    ],
  );
}

/** A picture loaded from a file feeds the output: a template that takes an image in. */
const editing = (): UiWorkflow =>
  workflow(
    [
      node(7, 'SaveImage', ['out'], { inputs: [input('images', 37)] }),
      node(2, 'LoadImage', ['x.png']),
    ],
    [link(37, [2, 0], [7, 0])],
  );

const WORKFLOWS: Record<string, UiWorkflow> = {
  plain: simpleT2i(),
  advanced_save: withOutput('SaveImageAdvanced', ['out', 'png', '8-bit', 'sRGB']),
  lora: withLora(),
  edit: editing(),
  unknown_sampler: simpleT2i({ sampler: [1, 'fixed', 4, 1, 'no_such_sampler', 'simple', 1] }),
};

/** A record without one key. */
const without = <T>(record: Readonly<Record<string, T>>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

const file = (path: string) => ({ path, bytes: 1000, sha256: 'a'.repeat(64) });

function deps(over: Partial<CatalogBuildDeps> = {}): CatalogBuildDeps {
  return {
    index: {
      version: '9.9.9',
      entries: Object.keys(WORKFLOWS).map((name) => ({
        name,
        mediaType: 'image',
        openSource: true,
      })),
      workflow: (name) => {
        const ui = WORKFLOWS[name];
        return ui === undefined
          ? undefined
          : { ui, sha256: createHash('sha256').update(name).digest('hex') };
      },
    },
    fixture,
    lookup: fakeRepoLookup([
      fakeRepo('owner/base', [file('base.safetensors')]),
      fakeRepo('owner/style', [file('style.safetensors')]),
    ]),
    postprocess: [],
    stored: { entries: [], unbuilt: [] },
    overlay: {},
    engine: 'comfy',
    search: () => Promise.resolve([]),
    familyBases: {},
    knobSplices: {},
    ...over,
  };
}

const review = (over: Record<string, unknown>) => ({
  id: 'plain-model',
  label: 'Plain',
  short: 'plain',
  maker: 'Maker',
  card: 'owner/base',
  rank: 1,
  license: { name: 'MIT', commercial: 'yes' },
  defaultsSource: 'template',
  limits: { minSide: 256, maxSide: 2048, multipleOf: 16 },
  advanced: { steps: [1, 50], cfg: [1, 10, 0.5] },
  ...over,
});

describe('buildCatalog over the open image templates', () => {
  it('builds what the engine runs, keeps a LoRA the graph fixes, and gives every other template its reason', async () => {
    const catalog = await buildCatalog(deps());
    const built = Object.fromEntries(catalog.entries.map((entry) => [entry.manifest.id, entry]));
    expect(Object.keys(built).sort()).toEqual(['advanced-save', 'lora', 'plain']);
    expect(built.lora?.manifest.sources).toHaveProperty('lora');
    expect(built.lora?.manifest.catalog?.roles).toMatchObject({ lora: 'addon' });
    expect(built['advanced-save']?.graph['7']?.class_type).toBe('SaveImage');
    const reasons = Object.fromEntries(catalog.unbuilt.map((row) => [row.template, row.reason]));
    expect(Object.keys(reasons).sort()).toEqual(['edit', 'unknown_sampler']);
    expect(reasons.unknown_sampler).toBe(ENGINE_UPDATE);
    expect(reasons.edit).not.toBe(ENGINE_UPDATE);
  });

  it('withdraws a stored entry the engine can no longer run unless its files are here, keeps it in the store and keeps the reason either way', async () => {
    const first = await buildCatalog(deps());
    const plain = first.entries.find((entry) => entry.manifest.id === 'plain');
    if (plain === undefined) {
      throw new Error('the plain template did not build');
    }
    const refused = {
      ...plain,
      graph: Object.fromEntries(
        Object.entries(plain.graph).map(([id, node]) => [
          id,
          node.class_type === 'VAEDecode' ? { ...node, class_type: 'FutureDecode' } : node,
        ]),
      ),
      manifest: {
        ...plain.manifest,
        catalog: {
          ...plain.manifest.catalog,
          template: { ...plain.manifest.catalog?.template, name: 'unknown_sampler' },
        },
      },
    } as typeof plain;
    const stored = { entries: [refused], unbuilt: [] };
    const gone = await buildCatalog(deps({ stored, isInstalled: () => Promise.resolve(false) }));
    expect(gone.withdrawn).toEqual([plain.manifest.id]);
    expect(gone.entries.map((entry) => entry.manifest.id)).toContain(plain.manifest.id);
    expect(gone.unbuilt.find((row) => row.template === 'unknown_sampler')?.reason).toBe(
      ENGINE_UPDATE,
    );
    const here = await buildCatalog(deps({ stored, isInstalled: () => Promise.resolve(true) }));
    expect(here.withdrawn).toBeUndefined();
    expect(here.unbuilt.find((row) => row.template === 'unknown_sampler')?.reason).toBe(
      ENGINE_UPDATE,
    );
    // The template moved past the engine, the graph the entry holds did not: it still runs, so nothing is withdrawn.
    const runs = await buildCatalog(
      deps({
        stored: { entries: [{ ...refused, graph: plain.graph }], unbuilt: [] },
        isInstalled: () => Promise.resolve(false),
      }),
    );
    expect(runs.withdrawn).toBeUndefined();
  });

  it('goes on when an overlay names a sibling or an extra template that is gone, and says so', async () => {
    const notes: string[] = [];
    const overlay = {
      plain: review({ extraTemplates: ['gone'], skipSiblings: ['gone.safetensors'] }),
    } as unknown as CatalogOverlay;
    const catalog = await buildCatalog(deps({ overlay, note: (line) => notes.push(line) }));
    expect(catalog.entries.map((entry) => entry.manifest.id)).toContain('plain-model');
    expect(notes).toHaveLength(2);
  });

  it('gives a stored entry of an unchanged graph the file an older build did not see', async () => {
    const first = await buildCatalog(deps());
    const lora = first.entries.find((entry) => entry.manifest.id === 'lora');
    if (lora === undefined) {
      throw new Error('the LoRA template did not build');
    }
    const sources = without(lora.manifest.sources ?? {}, 'lora');
    const files = without(lora.bindings.files, 'lora');
    const roles = without(lora.manifest.catalog?.roles ?? {}, 'lora');
    const older = {
      ...lora,
      manifest: { ...lora.manifest, sources, catalog: { ...lora.manifest.catalog, roles } },
      bindings: { ...lora.bindings, files },
    } as typeof lora;
    const again = await buildCatalog(deps({ stored: { entries: [older], unbuilt: [] } }));
    const kept = again.entries.find((entry) => entry.manifest.id === 'lora');
    expect(kept?.manifest.version).toBe(lora.manifest.version);
    expect(Object.keys(kept?.manifest.sources ?? {}).sort()).toEqual(
      Object.keys(lora.manifest.sources ?? {}).sort(),
    );
    expect(kept?.bindings.files.lora).toEqual(lora.bindings.files.lora);
  });

  it('reads the header of each entry main file for its signature, once, and a stored entry of the same graph takes it', async () => {
    const reads: string[] = [];
    const header = ({ path }: { path: string }) => {
      reads.push(path);
      return Promise.resolve({ 'blocks.0.weight': { dtype: 'F16', shape: [2, 2] } });
    };
    const first = await buildCatalog(deps({ header }));
    const signed = (entries: readonly TemplateEntry[]) =>
      entries.every((entry) => entry.manifest.catalog?.signature !== undefined);
    expect(first.entries).not.toHaveLength(0);
    expect(signed(first.entries)).toBe(true);
    const made = reads.length;
    const known = await buildCatalog(deps({ header, stored: first }));
    expect(signed(known.entries)).toBe(true);
    // what a stored entry costs is the VAE's header for transparency, one a build: its signature is not read again; a template the
    // engine cannot run asks for its main file's header each build (the reader keeps the answer by the file's hash)
    expect(reads.length - made).toBe(
      first.entries.length + known.unbuilt.filter((row) => row.signature !== undefined).length,
    );
    const older = first.entries.map((entry) => ({
      ...entry,
      manifest: {
        ...entry.manifest,
        catalog: { ...entry.manifest.catalog, signature: undefined },
      },
    })) as typeof first.entries;
    const filled = await buildCatalog(deps({ header, stored: { entries: older, unbuilt: [] } }));
    expect(signed(filled.entries)).toBe(true);
    expect(filled.entries.map((entry) => entry.manifest.version)).toEqual(
      first.entries.map((entry) => entry.manifest.version),
    );
  });
});
