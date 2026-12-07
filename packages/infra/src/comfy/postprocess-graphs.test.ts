import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { EngineJobSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { buildPostProcessJob } from './postprocess-graphs.ts';

import type { EnginePostJob } from '@onart/contracts';

interface GraphNode {
  readonly class_type: string;
  readonly inputs: Record<string, unknown>;
}

const HASH = 'a'.repeat(64);

/** A 1024×1280 source that ends at 1638×2048. */
const JOB: EnginePostJob = {
  jobId: 'job_0123456789',
  kind: 'upscale-2048',
  input: { name: `${HASH}.png`, sha256: HASH, source: 'E:\\out\\red-scarf\\a.png' },
  source: { width: 1024, height: 1280 },
  target: { width: 1638, height: 2048 },
};

type Spec = readonly [unknown, Record<string, unknown>?];
interface NodeSpec {
  readonly input: { readonly required: Record<string, Spec> };
  readonly output: readonly string[];
  readonly runtimeChoices?: readonly string[];
}
type Nodes = Record<string, NodeSpec>;
type Graph = Record<string, GraphNode>;

/** What is wrong with a link input: it must come from an output of the type the input wants. */
const linkIssue = (link: readonly unknown[], type: unknown, graph: Graph, nodes: Nodes): string => {
  const [from, index] = link as [string, number];
  const produced = nodes[graph[from]?.class_type ?? '']?.output[index];
  return produced === type ? '' : `links to ${String(produced)}, wants ${String(type)}`;
};

/** What is wrong with a number input: a whole number for INT, inside the spec's range. */
const numberIssue = (value: unknown, type: unknown, options: Record<string, unknown>): string => {
  const { min, max } = options as { min?: number; max?: number };
  const ok =
    typeof value === 'number' &&
    (type !== 'INT' || Number.isInteger(value)) &&
    (min === undefined || value >= min) &&
    (max === undefined || value <= max);
  return ok
    ? ''
    : `${JSON.stringify(value)} is not a ${String(type)} in ${String(min)}..${String(max)}`;
};

/** What is wrong with one input of one node against its spec ('' when nothing). */
const inputIssue = (
  value: unknown,
  spec: Spec,
  node: { graph: Graph; nodes: Nodes; runtime: boolean },
): string => {
  const [type, options = {}] = spec;
  if (Array.isArray(value)) {
    return linkIssue(value, type, node.graph, node.nodes);
  }
  if (type === 'INT' || type === 'FLOAT') {
    return numberIssue(value, type, options);
  }
  if (Array.isArray(type) && !node.runtime && !type.includes(value)) {
    return `${JSON.stringify(value)} is not one of ${type.join(', ')}`;
  }
  return '';
};

/** What a graph gets wrong against the engine's node specs: unknown classes, missing or extra inputs, bad types, ranges, choices. */
const issuesOf = (graph: Graph, nodes: Nodes): string[] =>
  Object.entries(graph).flatMap(([id, node]) => {
    const spec = nodes[node.class_type];
    if (spec === undefined) {
      return [`${id}: no class ${node.class_type}`];
    }
    const names = new Set([...Object.keys(spec.input.required), ...Object.keys(node.inputs)]);
    return [...names].flatMap((name) => {
      const input = spec.input.required[name];
      const value = node.inputs[name];
      if (input === undefined || value === undefined) {
        return [`${id}.${name}: ${input === undefined ? 'unknown input' : 'missing'}`];
      }
      const runtime = spec.runtimeChoices?.includes(name) === true;
      const issue = inputIssue(value, input, { graph, nodes, runtime });
      return issue === '' ? [] : [`${id}.${name}: ${issue}`];
    });
  });

const golden = (name: string): unknown =>
  JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', `${name}.json`), 'utf8'));

describe('buildPostProcessJob upscale-2048', () => {
  it('builds the upscale after the degrid: degrid → Remacri ×4 → Lanczos → SaveImage (golden)', () => {
    expect(buildPostProcessJob(JOB).payload).toEqual(golden('graph-upscale-2048'));
  });

  it('is a comfy job with the source as its one staged input', () => {
    const built = buildPostProcessJob(JOB);
    expect(EngineJobSchema.safeParse(built).success).toBe(true);
    expect(built.engine).toBe('comfy');
    expect(built.jobId).toBe(JOB.jobId);
    expect(built.inputs).toEqual([JOB.input]);
  });

  it('puts the target size on the Lanczos node and nothing else changes', () => {
    const square = buildPostProcessJob({
      ...JOB,
      source: { width: 1024, height: 1024 },
      target: { width: 2048, height: 2048 },
    }).payload as Record<string, { inputs: Record<string, unknown> }>;
    expect(square['5']?.inputs).toMatchObject({ width: 2048, height: 2048 });
    expect(Object.keys(square)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('only links to nodes that exist, earlier in the graph', () => {
    const graph = buildPostProcessJob(JOB).payload as Record<
      string,
      { inputs: Record<string, unknown> }
    >;
    for (const [id, node] of Object.entries(graph)) {
      for (const value of Object.values(node.inputs)) {
        if (Array.isArray(value)) {
          expect(graph[String(value[0])]).toBeDefined();
          expect(Number(value[0])).toBeLessThan(Number(id));
        }
      }
    }
  });

  it('matches the node specs of the pinned ComfyUI (types, links, ranges, choices)', () => {
    const { nodes } = golden('object-info-postprocess') as { nodes: Record<string, NodeSpec> };
    const graph = buildPostProcessJob(JOB).payload as Graph;
    expect(issuesOf(graph, nodes)).toEqual([]);
    // The checker itself catches what it is for.
    const scale = graph['5'];
    const broken: Graph =
      scale === undefined
        ? graph
        : { ...graph, '5': { ...scale, inputs: { ...scale.inputs, width: 0.5 } } };
    expect(issuesOf(broken, nodes)).toHaveLength(1);
  });
});

describe('buildPostProcessJob upscale-2048 of a transparent source', () => {
  const TRANSPARENT: EnginePostJob = { ...JOB, transparent: true };

  it('joins LoadImage’s mask back as the alpha before the degrid (golden)', () => {
    expect(buildPostProcessJob(TRANSPARENT).payload).toEqual(
      golden('graph-upscale-2048-transparent'),
    );
  });

  it('keeps the opaque graph as it was: no join, the same ids', () => {
    const opaque = JSON.stringify(buildPostProcessJob(JOB).payload);
    expect(opaque).not.toContain('JoinImageWithAlpha');
    expect(Object.keys(buildPostProcessJob(JOB).payload)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('matches the node specs and links only to earlier nodes', () => {
    const { nodes } = golden('object-info-postprocess') as { nodes: Record<string, NodeSpec> };
    const graph = buildPostProcessJob(TRANSPARENT).payload as Graph;
    expect(issuesOf(graph, nodes)).toEqual([]);
    for (const [id, node] of Object.entries(graph)) {
      for (const value of Object.values(node.inputs)) {
        if (Array.isArray(value)) {
          expect(Number(value[0])).toBeLessThan(Number(id));
        }
      }
    }
  });

  it('turns into the same session graph around the join', () => {
    const graph = buildPostProcessJob(TRANSPARENT, true).payload as Graph;
    expect(graph['1']?.class_type).toBe('OnartLoadMemory');
    expect(graph['2']?.inputs).toEqual({ image: ['1', 0], alpha: ['1', 1] });
    expect(graph['7']?.class_type).toBe('OnartSaveMemory');
  });
});

describe('buildPostProcessJob cutout', () => {
  const CUTOUT: EnginePostJob = { ...JOB, kind: 'cutout', target: { width: 1024, height: 1280 } };

  it('builds LoadImage → OnartCutout (base, rgba output) → SaveImage (golden)', () => {
    expect(buildPostProcessJob(CUTOUT).payload).toEqual(golden('graph-cutout'));
  });

  it('is a comfy job with the source as its one staged input', () => {
    const built = buildPostProcessJob(CUTOUT);
    expect(EngineJobSchema.safeParse(built).success).toBe(true);
    expect(built.inputs).toEqual([CUTOUT.input]);
  });

  it('matches the node specs and saves the rgba output, not the mask', () => {
    const { nodes } = golden('object-info-postprocess') as { nodes: Record<string, NodeSpec> };
    const graph = buildPostProcessJob(CUTOUT).payload as Graph;
    expect(issuesOf(graph, nodes)).toEqual([]);
    expect(graph['3']?.inputs.images).toEqual(['2', 0]);
  });
});

describe('buildPostProcessJob for a session', () => {
  const CUTOUT: EnginePostJob = { ...JOB, kind: 'cutout', target: { width: 1024, height: 1280 } };

  it('upscale-2048 reads from memory and ends in OnartSaveMemory (golden)', () => {
    expect(buildPostProcessJob(JOB, true).payload).toEqual(golden('graph-upscale-2048-session'));
  });

  it('cutout reads from memory and ends in OnartSaveMemory (golden)', () => {
    expect(buildPostProcessJob(CUTOUT, true).payload).toEqual(golden('graph-cutout-session'));
  });

  it('is the same job otherwise: the source stays the one input for the caller to stash', () => {
    const built = buildPostProcessJob(JOB, true);
    expect(EngineJobSchema.safeParse(built).success).toBe(true);
    expect(built.inputs).toEqual([JOB.input]);
    expect(built.session).toBe(true); // the engine then takes the picture from its memory
    expect(buildPostProcessJob(JOB, false).session).toBeUndefined();
    expect(JSON.stringify(buildPostProcessJob(JOB, false))).not.toContain('Memory');
  });
});

describe('buildPostProcessJob over a picked helper model', () => {
  const { nodes } = golden('object-info-postprocess') as { nodes: Record<string, NodeSpec> };
  const PICK = {
    file: 'sub/RealESRGAN_x4plus.pth',
    runner: 'upscale' as const,
    name: 'Real-ESRGAN x4plus',
    sha256: 'b'.repeat(64),
  };

  it('upscales with the picked file, by the engine’s own name, and no degrid when told so (golden)', () => {
    const job: EnginePostJob = { ...JOB, kind: 'upscale', helper: PICK, degrid: false };
    const graph = buildPostProcessJob(job).payload as Graph;
    expect(graph).toEqual(golden('graph-upscale-picked-no-degrid'));
    expect(issuesOf(graph, nodes)).toEqual([]);
  });

  it('keeps the degrid with a pick, and a transparent source its join, in the ids the golden of today gives', () => {
    const graph = buildPostProcessJob({ ...JOB, transparent: true, helper: PICK }).payload as Graph;
    expect(Object.values(graph).map((node) => node.class_type)).toEqual([
      'LoadImage',
      'JoinImageWithAlpha',
      'OnartDegrid',
      'UpscaleModelLoader',
      'ImageUpscaleWithModel',
      'ImageScale',
      'SaveImage',
    ]);
    expect(issuesOf(graph, nodes)).toEqual([]);
  });

  it('restores with the picked file at the source’s size: no degrid, no resize, the join only for a transparent source (golden)', () => {
    const helper = { ...PICK, file: 'sub/1x_DeJPG.pth' };
    const job: EnginePostJob = {
      ...JOB,
      kind: 'restore',
      target: { width: 1024, height: 1280 },
      helper,
    };
    const graph = buildPostProcessJob(job).payload as Graph;
    expect(graph).toEqual(golden('graph-restore'));
    expect(issuesOf(graph, nodes)).toEqual([]);
    const joined = buildPostProcessJob({ ...job, transparent: true }).payload as Graph;
    expect(Object.values(joined).map((node) => node.class_type)).toEqual([
      'LoadImage',
      'JoinImageWithAlpha',
      'UpscaleModelLoader',
      'ImageUpscaleWithModel',
      'SaveImage',
    ]);
    expect(() => buildPostProcessJob({ ...job, helper: undefined })).toThrow();
  });

  it('upscales with SeedVR2 through the engine’s own nodes, the VAE from its companion, with the source’s alpha joined before them (goldens)', () => {
    const helper = {
      file: 'seedvr2_3b_int8_convrot.safetensors',
      runner: 'seedvr2' as const,
      name: 'SeedVR2 3B',
      sha256: 'c'.repeat(64),
      companions: { vae: { file: 'seedvr2_ema_vae_fp16.safetensors', sha256: 'd'.repeat(64) } },
    };
    const job: EnginePostJob = { ...JOB, kind: 'upscale', helper };
    const graph = buildPostProcessJob(job).payload as Graph;
    expect(graph).toEqual(golden('graph-upscale-seedvr2'));
    expect(issuesOf(graph, nodes)).toEqual([]);
    const joined = buildPostProcessJob({ ...job, transparent: true }).payload as Graph;
    expect(joined).toEqual(golden('graph-upscale-seedvr2-transparent'));
    expect(issuesOf(joined, nodes)).toEqual([]);
    // it takes no degrid, whatever the job says of it
    expect(buildPostProcessJob({ ...job, degrid: undefined }).payload).toEqual(graph);
    expect(() =>
      buildPostProcessJob({ ...job, helper: { ...helper, companions: undefined } }),
    ).toThrow();
  });

  it('cuts out with a stock BiRefNet through the engine’s own nodes, the mask inverted into the alpha (golden)', () => {
    const job: EnginePostJob = {
      ...JOB,
      kind: 'cutout',
      target: { width: 1024, height: 1280 },
      helper: {
        file: 'birefnet.safetensors',
        runner: 'birefnet',
        name: 'BiRefNet',
        sha256: 'c'.repeat(64),
      },
    };
    const graph = buildPostProcessJob(job).payload as Graph;
    expect(graph).toEqual(golden('graph-cutout-birefnet'));
    expect(issuesOf(graph, nodes)).toEqual([]);
  });

  it('cuts out with a nobg model through our node of it, over the engine’s name of its file (golden)', () => {
    const job: EnginePostJob = {
      ...JOB,
      kind: 'cutout',
      target: { width: 1024, height: 1280 },
      helper: {
        file: 'hf/feyninc/FeyNobg/model.safetensors',
        runner: 'nobg',
        name: 'FeyNobg',
        sha256: 'e'.repeat(64),
      },
    };
    const graph = buildPostProcessJob(job).payload as Graph;
    expect(graph).toEqual(golden('graph-cutout-nobg'));
    expect(issuesOf(graph, nodes)).toEqual([]);
  });

  it('keeps InSPyReNet’s node for its own checkpoints and reads the mode from the file name', () => {
    const job: EnginePostJob = {
      ...JOB,
      kind: 'cutout',
      helper: {
        file: 'ckpt_base_nightly.pth',
        runner: 'inspyrenet',
        name: 'x',
        sha256: 'd'.repeat(64),
      },
    };
    const graph = buildPostProcessJob(job).payload as Graph;
    expect(graph['2']).toEqual({
      class_type: 'OnartCutout',
      inputs: { image: ['1', 0], mode: 'base-nightly' },
    });
  });
});
