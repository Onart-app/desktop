import { checkAdapter } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeTemplateAdapter } from './adapter.ts';
import { buildTemplateGraph, loaderName } from './build-job.ts';
import { canonicalGraph } from '@onart/contracts';
import { defaultJob } from './fixtures/jobs.ts';
import { sentinelViolations } from './fixtures/sentinel.ts';
import { toyEntry } from './fixtures/toy.ts';
import { TEMPLATE_ENTRIES } from './index.ts';

import type { ComfyGraph } from '@onart/contracts';

describe('loaderName', () => {
  const { manifest } = toyEntry();
  const files = (role: string, variant: string) => ({
    [role]: { variant, sha256: '0'.repeat(64) },
  });

  it('names the default variant when the job names none, a stale id, or no files at all', () => {
    expect(loaderName(manifest, 'diffusion', undefined)).toBe('m_bf16.safetensors');
    expect(loaderName(manifest, 'diffusion', {})).toBe('m_bf16.safetensors');
    expect(loaderName(manifest, 'diffusion', files('diffusion', 'dropped'))).toBe(
      'm_bf16.safetensors',
    );
  });

  it('names the variant the job carries', () => {
    expect(loaderName(manifest, 'diffusion', files('diffusion', 'int8'))).toBe(
      'm_int8.safetensors',
    );
  });

  it("puts the collision sub-folder in front of the name with a backslash, the separator ComfyUI's lists use on Windows", () => {
    expect(loaderName(manifest, 'vae', undefined)).toBe('Owner__repo\\ae.safetensors');
  });

  it("joins the sub-folder with the separator of the engine's own file list", () => {
    expect(loaderName(manifest, 'vae', undefined, '/')).toBe('Owner__repo/ae.safetensors');
  });
});

describe('buildTemplateGraph', () => {
  const entry = toyEntry();
  const job = {
    ...defaultJob(entry.manifest),
    promptResolved: 'a fox',
    negative: 'blur',
    seed: 77,
    steps: 12,
    cfg: 4.5,
    sampler: 'heun',
    scheduler: 'simple',
    width: 768,
    height: 640,
  };

  it('writes the job into the bound inputs, both size targets, batch 1, the files and the output prefix', () => {
    const graph = buildTemplateGraph(entry, job);
    expect(graph['10']?.inputs.text).toBe('a fox');
    expect(graph['11']?.inputs.text).toBe('blur');
    expect(graph['12']?.inputs).toMatchObject({
      seed: 77,
      steps: 12,
      cfg: 4.5,
      sampler_name: 'heun',
      scheduler: 'simple',
    });
    expect(graph['13']?.inputs).toMatchObject({ width: 768, height: 640, batch_size: 1 });
    expect(graph['20']?.inputs).toMatchObject({ width: 768, height: 640 });
    expect(graph['1']?.inputs.unet_name).toBe('m_bf16.safetensors');
    expect(graph['2']?.inputs.vae_name).toBe('Owner__repo\\ae.safetensors');
    expect(graph['15']?.inputs.filename_prefix).toBe('onart/job_0000000001');
  });

  it('writes the prompt and the negative into every slot of their role', () => {
    const more = {
      ...entry,
      graph: {
        ...entry.graph,
        '30': {
          class_type: 'CLIPTextEncode',
          inputs: { text: 'refiner', clip: ['3', 0] as [string, number] },
        },
        '31': {
          class_type: 'CLIPTextEncode',
          inputs: { text: 'refiner neg', clip: ['3', 0] as [string, number] },
        },
      },
      bindings: {
        ...entry.bindings,
        positiveAlso: [{ node: '30', input: 'text' }],
        negativeAlso: [{ node: '31', input: 'text' }],
      },
    };
    const graph = buildTemplateGraph(more, job);
    expect([graph['10']?.inputs.text, graph['30']?.inputs.text]).toEqual(['a fox', 'a fox']);
    expect([graph['11']?.inputs.text, graph['31']?.inputs.text]).toEqual(['blur', 'blur']);
  });

  it('draws an off-grid frame in its draw box: both size targets take the box, not the frame', () => {
    const graph = buildTemplateGraph(entry, {
      ...job,
      width: 765,
      height: 640,
      draw: { width: 768, height: 640, left: 1, top: 0 },
    });
    expect(graph['13']?.inputs).toMatchObject({ width: 768, height: 640 });
    expect(graph['20']?.inputs).toMatchObject({ width: 768, height: 640 });
  });

  it('leaves the unbound inputs as the template had them and does not touch the entry', () => {
    const before = canonicalGraph(entry.graph);
    const graph = buildTemplateGraph(entry, job);
    expect(graph['12']?.inputs.denoise).toBe(1);
    expect(graph['20']?.inputs.max_shift).toBe(1.15);
    expect(canonicalGraph(entry.graph)).toBe(before);
  });

  it('falls back to the manifest sampler and scheduler for a job that names none', () => {
    const bare = { ...job } as Partial<typeof job>;
    delete bare.sampler;
    delete bare.scheduler;
    const graph = buildTemplateGraph(entry, bare as typeof job);
    expect(graph['12']?.inputs).toMatchObject({ sampler_name: 'euler', scheduler: 'normal' });
  });

  it('writes no negative for a model whose manifest takes none', () => {
    const quiet = {
      ...entry,
      manifest: {
        ...entry.manifest,
        features: { ...entry.manifest.features, negative: false as const },
      },
    };
    expect(buildTemplateGraph(quiet, job)['11']?.inputs.text).toBe('sample neg');
  });

  it('throws for a binding on a node the graph lacks', () => {
    const broken = {
      ...entry,
      bindings: { ...entry.bindings, seed: { node: '99', input: 'seed' } },
    };
    expect(() => buildTemplateGraph(broken, job)).toThrow(/no node 99/);
  });
});

describe('makeTemplateAdapter', () => {
  const entry = toyEntry();
  const adapter = makeTemplateAdapter(entry);

  it('hands the engine the converted graph with no input files', () => {
    const built = adapter.buildJob(defaultJob(entry.manifest));
    expect(built).toMatchObject({ jobId: 'job_0000000001', engine: 'comfy', inputs: [] });
    expect(built.payload['15']).toBeDefined();
  });

  it('passes the adapter contract check', () => {
    expect(checkAdapter(adapter, entry.manifest)).toEqual([]);
  });
});

describe('the sentinel test', () => {
  const entry = toyEntry();

  it('finds nothing wrong with a right entry', () => {
    expect(sentinelViolations(entry)).toEqual([]);
  });

  it('catches a negative bound to the prompt node (a binding through ConditioningZeroOut)', () => {
    const wrong = { ...entry, bindings: { ...entry.bindings, negative: entry.bindings.positive } };
    expect(sentinelViolations(wrong).join('\n')).toMatch(/SENTINEL-(NEGATIVE|PROMPT)/);
  });

  it('catches a missed ModelSampling size', () => {
    const wrong = {
      ...entry,
      bindings: { ...entry.bindings, size: entry.bindings.size.slice(0, 1) },
    };
    expect(sentinelViolations(wrong).join('\n')).toContain(
      '20.width is a job parameter but is not bound',
    );
  });

  it('catches a seed bound to the wrong input (a widget shift)', () => {
    const wrong = {
      ...entry,
      bindings: { ...entry.bindings, seed: { node: '12', input: 'steps' } },
    };
    expect(sentinelViolations(wrong)).not.toEqual([]);
  });
});

describe("the model's own knobs", () => {
  const zImage = TEMPLATE_ENTRIES.find((entry) => entry.manifest.id === 'z-image-turbo');
  const flux = TEMPLATE_ENTRIES.find((entry) => entry.manifest.id === 'flux1-dev');

  it("writes Z-Image's shift into the node that holds it, and nowhere else", () => {
    if (zImage === undefined) {
      throw new Error('the seed entry z-image-turbo is missing');
    }
    const job = defaultJob(zImage.manifest);
    const own = buildTemplateGraph(zImage, job);
    const moved = buildTemplateGraph(zImage, { ...job, params: { shift: 5 } });
    expect(own['57:11']?.inputs.shift).toBe(3);
    expect(moved['57:11']?.inputs.shift).toBe(5);
    expect({ ...moved, '57:11': own['57:11'] }).toEqual(own);
  });

  it("gives FLUX.1 dev its guidance only when it is moved: the job at 3.5 builds the template's own graph, a moved one splices FluxGuidance in front of the sampler", () => {
    if (flux === undefined) {
      throw new Error('the seed entry flux1-dev is missing');
    }
    const job = defaultJob(flux.manifest);
    expect(buildTemplateGraph(flux, job)['194:50']?.inputs.positive).toEqual(['194:49', 0]);
    const moved = buildTemplateGraph(flux, { ...job, params: { guidance: 6 } });
    const spliced = moved['194:50']?.inputs.positive;
    expect(Array.isArray(spliced) ? moved[String(spliced[0])] : undefined).toEqual({
      class_type: 'FluxGuidance',
      inputs: { conditioning: ['194:49', 0], guidance: 6 },
    });
    // the zeroed negative still reads the text encoder, not the guided link
    expect(moved['194:52']?.inputs.conditioning).toEqual(['194:49', 0]);
  });

  it('refuses a knob the entry does not have rather than drop it from a frame whose key holds it', () => {
    const entry = toyEntry();
    expect(() =>
      buildTemplateGraph(entry, { ...defaultJob(entry.manifest), params: { shift: 1 } }),
    ).toThrow('no knob shift');
  });
});

describe('a mode that starts on a picture', () => {
  const entry = TEMPLATE_ENTRIES.find((one) => one.manifest.id === 'z-image-turbo');
  if (entry === undefined) {
    throw new Error('the z-image-turbo entry is gone');
  }
  const picture = {
    ref: 'ast_0000000100',
    sha256: 'a'.repeat(64),
    path: 'E:\\in\\a.png',
    width: 512,
    height: 512,
  } as const;
  const base = defaultJob(entry.manifest);
  const sampler = entry.bindings.recipe?.latent.node ?? '';

  it('encodes the start image into the sampler at the job strength, stages it, and leaves the entry as it was', () => {
    const before = canonicalGraph(entry.graph);
    const job = { ...base, mode: 'img2img', strength: 0.4, init: picture };
    const built = makeTemplateAdapter(entry).buildJob(job);
    const graph = built.payload as ComfyGraph;
    const encode = Object.values(graph).find((node) => node.class_type === 'VAEEncode');
    expect(encode).toBeDefined();
    expect(graph[sampler]?.inputs.latent_image).toEqual([
      Object.keys(graph).find((id) => graph[id] === encode),
      0,
    ]);
    expect(graph[entry.bindings.recipe?.strength?.node ?? '']?.inputs.denoise).toBe(0.4);
    expect(built.inputs.map((input) => input.sha256)).toEqual([picture.sha256]);
    expect(graph[entry.bindings.size[0]?.node ?? '']).toBeUndefined();
    expect(canonicalGraph(entry.graph)).toBe(before);
  });

  it('runs the text encoder on the processor when the placement says so', () => {
    const slot = entry.bindings.recipe?.device;
    const graph = (placement?: 'cpu') =>
      makeTemplateAdapter(entry).buildJob(
        base,
        placement === undefined ? undefined : { textEncoder: placement },
      ).payload as ComfyGraph;
    expect(graph('cpu')[slot?.node ?? '']?.inputs.device).toBe('cpu');
    expect(graph()[slot?.node ?? '']?.inputs.device).not.toBe('cpu');
  });
});
