/**
 * Edit templates: templates of the pinned package that take pictures are built into entries with modes, and the
 * graph a job builds for each mode is what the engine accepts and what the mode promises. One template per kind of picture input,
 * built the way the importer builds them (a catalog build over the whole node list), then every mode is run through the adapter
 * contract check and the node list's own check.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { makeTemplateAdapter } from '../../adapters/comfy-template/src/adapter.ts';
import { buildTemplateGraph } from '../../adapters/comfy-template/src/build-job.ts';
import {
  manifestChoices,
  modeJobs,
  outputSizeOf,
} from '../../adapters/comfy-template/src/fixtures/entry-checks.ts';
import { defaultJob } from '../../adapters/comfy-template/src/fixtures/jobs.ts';
import {
  checkAdapter,
  checkGraph,
  GenerationRequestSchema,
  TemplateEntrySchema,
  validateRequest,
} from '../../packages/contracts/src/index.ts';
import {
  buildCatalog,
  joinInto,
  pictureModeOf,
  withOwnModes,
} from '../../packages/core/src/template-catalog/index.ts';
import { repoLookupOf } from './testing.ts';

import type {
  ComfyGraph,
  ObjectInfoFixture,
  ResolvedJob,
  TemplateEntry,
} from '../../packages/contracts/src/index.ts';
import type { UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';

const TEMPLATES = join(import.meta.dirname, 'fixtures', 'templates');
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

/** The templates, one per kind of picture input. */
const KINDS = {
  'a reference that may be left out, and a size read from a picture': 'image_mage_flow_edit_int8',
  'a start picture and a mask': 'flux_fill_inpaint_example',
  'a start picture': 'flux_canny_model_example',
  'a control picture': 'sd3.5_large_canny_controlnet_example',
  'a style picture': 'sdxl_revision_text_prompts',
} as const;

const read = (name: string): UiWorkflow =>
  JSON.parse(readFileSync(join(TEMPLATES, `${name}.json`), 'utf8')) as UiWorkflow;

/** A catalog build over the templates, as the importer runs it. */
async function build(names: readonly string[]): Promise<Record<string, TemplateEntry>> {
  const catalog = await buildCatalog({
    index: {
      version: '0.1.129',
      entries: names.map((name) => ({ name, mediaType: 'image', openSource: true })),
      workflow: (name) => ({
        ui: read(name),
        sha256: createHash('sha256').update(name).digest('hex'),
      }),
    },
    fixture: nodeList,
    lookup: repoLookupOf(names.map(read), nodeList),
    postprocess: [],
    stored: { entries: [], unbuilt: [] },
    overlay: {},
    engine: 'comfy',
    search: () => Promise.resolve([]),
    familyBases: {},
    knobSplices: {},
  });
  return Object.fromEntries(
    catalog.entries.map((entry) => [entry.manifest.catalog?.template?.name ?? '', entry]),
  );
}

const check = (entry: TemplateEntry, graph: ComfyGraph): string[] =>
  checkGraph(graph, nodeList.specs, {
    runtimeChoices: new Set(['LoadImage.image']),
    manifestChoices: manifestChoices(entry),
  });

const built = await build(Object.values(KINDS));

const classesOf = (graph: ComfyGraph): string[] =>
  Object.values(graph).map((node) => node.class_type);

describe.each(Object.entries(KINDS))('the template with %s', (_kind, name) => {
  const entry = built[name];

  it('is an entry that passes the adapter contract check in every mode', () => {
    expect(entry).toBeDefined();
    if (entry === undefined) {
      return;
    }
    expect(
      checkAdapter(makeTemplateAdapter(entry), entry.manifest, {
        outputSize: (made, one) => outputSizeOf(entry, made.payload, one),
      }),
    ).toEqual([]);
  });

  it('builds a graph the engine accepts for every shape of every mode', () => {
    expect(entry).toBeDefined();
    if (entry === undefined) {
      return;
    }
    const jobs = modeJobs(entry);
    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) {
      expect(check(entry, buildTemplateGraph(entry, job))).toEqual([]);
    }
  });
});

describe('the picture inputs, each on its own template', () => {
  const modeJob = (
    entry: TemplateEntry,
    mode: string,
    over: Partial<ResolvedJob> = {},
  ): ResolvedJob => ({ ...defaultJob(entry.manifest), mode, ...over });
  const picture = (index: number, width = 1024, height = 1024) => ({
    ref: `ast_00000000${String(index)}0` as const,
    sha256: String(index).repeat(64),
    path: String.raw`E:\check\picture-${String(index)}.png`,
    width,
    height,
  });
  const loads = (graph: ComfyGraph): string[] =>
    Object.values(graph)
      .filter((node) => node.class_type === 'LoadImage')
      .map((node) => String(node.inputs.image));

  it('stages a reference, and cuts the nodes of one that is left out; a size read from a picture becomes the job size', () => {
    const entry = built.image_mage_flow_edit_int8;
    expect(entry?.manifest.modes.edit).toMatchObject({
      refs: { min: 0, max: 1 },
      size: 'firstRef',
    });
    if (entry === undefined) {
      return;
    }
    const size = { width: 1024, height: 768 };
    const kept = buildTemplateGraph(
      entry,
      modeJob(entry, 'edit', { ...size, refs: [picture(1, 800, 600)] }),
    );
    const left = buildTemplateGraph(entry, modeJob(entry, 'edit', size));
    expect(loads(kept)).toHaveLength(1);
    expect(loads(left)).toEqual([]);
    expect(Object.keys(left).length).toBeLessThan(Object.keys(kept).length);
    for (const graph of [kept, left]) {
      const sized = entry.bindings.size.map(({ node, width, height }) => [
        graph[node]?.inputs[width],
        graph[node]?.inputs[height],
      ]);
      expect(sized).toEqual(sized.map(() => [1024, 768]));
    }
  });

  it('puts the mask file through a soft mask, where a start picture and a mask are taken', () => {
    const entry = built.flux_fill_inpaint_example;
    expect(entry?.manifest.modes.inpaint).toMatchObject({ init: true, mask: true, size: 'init' });
    if (entry === undefined) {
      return;
    }
    const graph = buildTemplateGraph(
      entry,
      modeJob(entry, 'inpaint', { init: picture(1), mask: picture(2) }),
    );
    expect(loads(graph).sort()).toEqual([`${'1'.repeat(64)}.png`, `${'2'.repeat(64)}.png`].sort());
    const holders = entry.bindings.pictures?.mask ?? [];
    expect(holders.length).toBeGreaterThan(0);
    for (const { node, input } of holders) {
      const from = graph[node]?.inputs[input];
      expect(Array.isArray(from) ? graph[String(from[0])]?.class_type : from).not.toBe('LoadImage');
    }
    expect(classesOf(graph)).toContain('ImageToMask');
  });

  it('starts a start picture at the strength asked', () => {
    const entry = built.flux_canny_model_example;
    expect(entry?.manifest.modes.img2img).toMatchObject({ init: true, size: 'init' });
    if (entry === undefined) {
      return;
    }
    const denoise = (strength: number): unknown =>
      Object.values(
        buildTemplateGraph(entry, modeJob(entry, 'img2img', { init: picture(1), strength })),
      ).find((node) => node.class_type === 'KSampler')?.inputs.denoise;
    expect(denoise(0.3)).not.toEqual(denoise(0.9));
  });

  it('stages a control picture as a named input, and refuses a job without it', () => {
    const entry = built['sd3.5_large_canny_controlnet_example'];
    expect(entry?.manifest.modes.control).toMatchObject({
      images: { control: { min: 1, max: 1 } },
    });
    if (entry === undefined) {
      return;
    }
    const graph = buildTemplateGraph(
      entry,
      modeJob(entry, 'control', { images: { control: [picture(3)] } }),
    );
    expect(loads(graph)).toEqual([`${'3'.repeat(64)}.png`]);
    expect(() => buildTemplateGraph(entry, modeJob(entry, 'control'))).toThrow();
  });

  it('takes a style picture with no prompt at all', () => {
    const entry = built.sdxl_revision_text_prompts;
    expect(entry?.manifest.modes.style).toMatchObject({ prompt: 'optional' });
    if (entry === undefined) {
      return;
    }
    const request = GenerationRequestSchema.parse({
      projectId: 'prj_0123456789',
      threadId: 'thr_abcdefghjk',
      model: entry.manifest.id,
      mode: 'style',
      prompt: '',
      images: { style: ['frm_0000000001', 'frm_0000000002'] },
    });
    expect(validateRequest(request, entry.manifest)).toEqual([]);
    const graph = buildTemplateGraph(
      entry,
      modeJob(entry, 'style', {
        prompt: '',
        promptResolved: '',
        images: { style: [picture(4), picture(5)] },
      }),
    );
    expect(loads(graph)).toEqual([`${'4'.repeat(64)}.png`, `${'5'.repeat(64)}.png`]);
  });
});

/** A value that must be there. */
function need<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('expected a value');
  }
  return value;
}

describe('an edit template of a model the catalog already has', () => {
  const edit = need(built.flux_canny_model_example);
  const made = need(pictureModeOf(edit.graph, edit.bindings));
  /** The model's own row as an older build left it: the same weights, a text-to-image mode alone. */
  const target = (): TemplateEntry => {
    const bindings = { ...edit.bindings, pictures: undefined };
    return {
      ...structuredClone(edit),
      bindings,
      manifest: {
        ...structuredClone(edit.manifest),
        id: 'the-model',
        modes: { t2i: { label: 'Text' } },
        catalog: {
          ...edit.manifest.catalog,
          template: { ...edit.manifest.catalog?.template, name: 'the_model_t2i' },
        },
      },
    } as TemplateEntry;
  };

  it('joins it as one more mode and leaves the hash, the version, the files and the graph as they were', () => {
    const row = target();
    expect(made.name).toBe('img2img');
    const joined = need(joinInto(row, edit, made));
    expect(Object.keys(joined.manifest.modes)).toEqual(['t2i', 'img2img']);
    expect(joined.graphSha256).toBe(row.graphSha256);
    expect(joined.manifest.version).toBe(row.manifest.version);
    expect(joined.manifest.sources).toEqual(row.manifest.sources);
    expect(joined.graph).toEqual(row.graph);
    expect(joined.graphs?.img2img?.graphSha256).toBe(edit.graphSha256);
    // it joins once: the entry it made is what a later build finds
    expect(joinInto(joined, edit, made)).toEqual(joined);
    // the same weights in another sampling are another model
    const other = {
      ...row,
      manifest: { ...row.manifest, defaults: { ...row.manifest.defaults, steps: 3 } },
    };
    expect(joinInto(other, edit, made)).toBeUndefined();
  });

  it('builds the mode from its own graph and the others from the entry’s', () => {
    const joined = need(joinInto(target(), edit, made));
    const job = defaultJob(joined.manifest);
    expect(Object.keys(buildTemplateGraph(joined, job))).toEqual(Object.keys(joined.graph));
    const picture = {
      ref: 'ast_0000000010' as const,
      sha256: '1'.repeat(64),
      path: String.raw`E:\check\picture-1.png`,
      width: 1024,
      height: 1024,
    };
    const graph = buildTemplateGraph(joined, {
      ...job,
      mode: 'img2img',
      init: picture,
      strength: 0.5,
    });
    expect(Object.values(graph).filter((node) => node.class_type === 'LoadImage')).toHaveLength(1);
  });

  it('keeps the joined mode valid when the entry’s knobs are read anew without one', () => {
    const joined = need(joinInto(target(), edit, made));
    const [lost] = Object.keys(joined.graphs?.img2img?.bindings.knobs ?? {});
    expect(lost).toBeDefined();
    const knobs = Object.fromEntries(
      Object.entries(joined.manifest.knobs ?? {}).filter(([name]) => name !== lost),
    );
    const bound = Object.fromEntries(
      Object.entries(joined.bindings.knobs ?? {}).filter(([name]) => name !== lost),
    );
    const reread = withOwnModes({
      ...joined,
      manifest: { ...joined.manifest, knobs },
      bindings: { ...joined.bindings, knobs: bound },
    });
    const parsed = TemplateEntrySchema.safeParse(reread);
    expect(parsed.error?.issues).toBeUndefined();
    expect(Object.keys(reread.graphs?.img2img?.bindings.knobs ?? {})).not.toContain(lost);
  });

  it('keeps a joined mode whose graph has no place for a LoRA block the entry gained, and refuses LoRAs there', () => {
    const row = target();
    const joined = need(
      joinInto({ ...row, manifest: { ...row.manifest, loras: undefined } }, edit, made),
    );
    const own = need(joined.graphs?.img2img);
    const unchained = Object.fromEntries(
      Object.entries(own.bindings).filter(([key]) => key !== 'model' && key !== 'clip'),
    ) as typeof own.bindings;
    // a later refresh gives the entry its LoRA block (`withLoraBlock`), which the joined graph cannot take
    const refreshed = withOwnModes({
      ...joined,
      manifest: { ...joined.manifest, loras: need(row.manifest.loras) },
      graphs: { img2img: { ...own, bindings: unchained } },
    });
    expect(Object.keys(refreshed.manifest.modes)).toEqual(['t2i', 'img2img']);
    expect(TemplateEntrySchema.safeParse(refreshed).error?.issues).toBeUndefined();
    const request = (mode: string) =>
      GenerationRequestSchema.parse({
        projectId: 'prj_0123456789',
        threadId: 'thr_abcdefghjk',
        model: refreshed.manifest.id,
        mode,
        prompt: 'a fox',
        loras: [{ name: 'style.safetensors' }],
        ...(mode === 'img2img' ? { init: 'frm_0000000001' } : {}),
      });
    const codes = (mode: string) =>
      validateRequest(request(mode), refreshed.manifest).map((one) => one.code);
    expect(codes('img2img')).toEqual(['mode-takes-no-lora']);
    expect(codes('t2i')).not.toContain('mode-takes-no-lora');
  });
});
