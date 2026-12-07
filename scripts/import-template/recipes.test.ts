/**
 * The recipes' anchors and modes over the shipped entries and the engine's whole node list: a stored entry's
 * upgrade moves neither its graph, hash, version nor files, and a mode the node list refuses is left out with a line.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { KNOB_SPLICES } from '../../adapters/comfy-template/src/knob-splices.ts';
import { TEMPLATE_OVERLAY } from '../../adapters/comfy-template/src/overlay.ts';
import { ManifestModeSchema, TemplateEntrySchema } from '../../packages/contracts/src/index.ts';
import {
  anchorsOf,
  buildCatalog,
  modesOf,
  offeredModes,
  withRecipes,
} from '../../packages/core/src/template-catalog/index.ts';
import { seededEntries } from './testing.ts';

import type {
  ComfyGraph,
  ObjectInfoFixture,
  TemplateBindings,
  TemplateEntry,
} from '../../packages/contracts/src/index.ts';

const PACKAGE = join(import.meta.dirname, '..', '..', 'adapters', 'comfy-template');
const read = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const engine = read(join(PACKAGE, 'node-lists', 'object-info-v0.44.2.json')) as ObjectInfoFixture;
const entries: TemplateEntry[] = seededEntries().map((entry) => TemplateEntrySchema.parse(entry));

describe('the shipped entries', () => {
  it('every one carries the anchors and modes its own graph gives, and every mode runs on the node list', () => {
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const notes: string[] = [];
      expect(anchorsOf(entry.graph, entry.bindings, engine.specs)).toEqual(entry.bindings.recipe);
      // the reviewed row of the entry's template says how many references its card names
      const row: { modes?: Record<string, object> } =
        (TEMPLATE_OVERLAY as Record<string, { modes?: Record<string, object> }>)[
          entry.manifest.catalog?.template?.name ?? ''
        ] ?? {};
      expect(
        withRecipes(entry, engine.specs, {
          overlay: row.modes ?? {},
          note: (line) => notes.push(line),
        }),
      ).toBe(entry);
      expect(notes).toEqual([]);
    }
  });

  it('gain anchors and modes from a refresh with their graph, hash, version and files unmoved', () => {
    const entry = entries.find((one) => one.manifest.id === 'flux1-dev');
    expect(entry).toBeDefined();
    const stored = TemplateEntrySchema.parse({
      ...entry,
      manifest: { ...entry?.manifest, modes: { t2i: { label: 'Text to image' } } },
      bindings: { ...entry?.bindings, recipe: undefined },
    });
    expect(stored.bindings.recipe).toBeUndefined();
    const upgraded = withRecipes(stored, engine.specs);
    expect(upgraded).toEqual(entry);
    expect(upgraded.graph).toEqual(stored.graph);
    expect(upgraded.graphSha256).toBe(stored.graphSha256);
    expect(upgraded.manifest.version).toBe(stored.manifest.version);
    expect(upgraded.manifest.sources).toEqual(stored.manifest.sources);
    expect(upgraded.bindings.files).toEqual(stored.bindings.files);
  });

  it('gain them in a refresh whatever the index holds: a version held for its files, a template gone', async () => {
    const entry = entries.find((one) => one.manifest.id === 'flux1-dev');
    const stored = TemplateEntrySchema.parse({
      ...entry,
      manifest: { ...entry?.manifest, modes: { t2i: { label: 'Text to image' } } },
      bindings: { ...entry?.bindings, recipe: undefined },
    });
    const catalog = await buildCatalog({
      index: { version: '9.9.9', entries: [], workflow: () => undefined },
      fixture: engine,
      postprocess: [],
      stored: { entries: [stored], unbuilt: [] },
      overlay: {},
      engine: 'comfy',
      knobSplices: KNOB_SPLICES,
    } as unknown as Parameters<typeof buildCatalog>[0]);
    expect(catalog.entries).toEqual([entry]);
  });

  it('keep their modes over a list that is not the whole one: the read and the build both refuse it', async () => {
    const entry = entries[0];
    if (entry === undefined) {
      throw new Error('no entries');
    }
    const specs = Object.fromEntries(
      Object.entries(engine.specs).filter(([name]) => name !== 'LoadImage'),
    );
    expect(() => offeredModes(entry, entry.bindings.recipe, specs)).toThrow(/whole node list/);
    await expect(
      buildCatalog({
        fixture: { ...engine, specs },
        stored: { entries: [entry], unbuilt: [] },
      } as unknown as Parameters<typeof buildCatalog>[0]),
    ).rejects.toThrow(/whole node list/);
  });

  it('leave a mode out, with a line, when the node list refuses the graph its recipe makes', () => {
    const entry = entries[0];
    if (entry === undefined) {
      throw new Error('no entries');
    }
    const specs = Object.fromEntries(
      Object.entries(engine.specs).filter(([name]) => name !== 'SetLatentNoiseMask'),
    );
    const notes: string[] = [];
    const modes = offeredModes(entry, entry.bindings.recipe, specs, {
      note: (line) => notes.push(line),
    });
    expect(Object.keys(modes)).toEqual(['t2i', 'img2img']);
    expect(notes).toHaveLength(1);
  });
});

describe('an encoder with picture slots', () => {
  const graph: ComfyGraph = {
    '3': {
      class_type: 'CLIPLoader',
      inputs: { clip_name: 'c.safetensors', type: 'qwen_image', device: 'default' },
    },
    '4': { class_type: 'VAELoader', inputs: { vae_name: 'v.safetensors' } },
    '5': {
      class_type: 'TextEncodeQwenImage21',
      inputs: { clip: ['3', 0], prompt: 'a', negative_prompt: '', resolution: 1024 },
    },
    '6': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
    '7': {
      class_type: 'KSampler',
      inputs: {
        positive: ['5', 0],
        negative: ['5', 1],
        latent_image: ['6', 0],
        seed: 1,
        steps: 20,
        cfg: 1,
        sampler_name: 'euler',
        scheduler: 'simple',
        denoise: 1,
      },
    },
    '8': { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: ['4', 0] } },
    '9': { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'x' } },
  };
  const bindings: TemplateBindings = {
    output: '9',
    positive: { node: '5', input: 'prompt' },
    seed: { node: '7', input: 'seed' },
    size: [{ node: '6', width: 'width', height: 'height' }],
    files: { textEncoder: { node: '3', input: 'clip_name' } },
  };

  it('is read from the node list: its slots, VAE, resolution step, latent output and the loader that can sit on the processor', () => {
    const anchors = anchorsOf(graph, bindings, engine.specs);
    expect(anchors?.refs).toMatchObject({
      node: '5',
      vae: 'vae',
      resolution: { input: 'resolution', step: 32 },
      latent: 2,
    });
    expect(anchors?.refs?.slots.slice(0, 2)).toEqual(['images.image_1', 'images.image_2']);
    expect(anchors?.device).toEqual({ node: '3', input: 'device' });
  });

  it('offers references and an edit on its own proportion beside the start image and the area edit', () => {
    const anchors = anchorsOf(graph, bindings, engine.specs);
    const modes = modesOf(
      anchors ?? {
        latent: bindings.positive,
        vae: { node: '', output: 0 },
        picture: bindings.positive,
      },
    );
    expect(Object.keys(modes)).toEqual(['t2i', 'edit', 'ref', 'img2img', 'inpaint']);
    expect(modes.edit).toMatchObject({ size: 'firstRef', grid: 32, refs: { min: 1 } });
    expect(modes.inpaint?.refs).toMatchObject({ min: 0 });
  });

  it('makes modes that read the same after the store parsed them, so a refresh does not rewrite the entry', () => {
    const anchors = anchorsOf(graph, bindings, engine.specs);
    for (const mode of Object.values(anchors === undefined ? {} : modesOf(anchors))) {
      expect(JSON.stringify(ManifestModeSchema.parse(mode))).toBe(JSON.stringify(mode));
    }
  });
});
