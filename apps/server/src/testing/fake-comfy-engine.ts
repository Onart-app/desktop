import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { firstRefSize, HELD_LOADERS } from '@onart/contracts';
import { flatPng, forgetJobFiles } from '@onart/infra/testing';

import { makeFakeComfyMemory } from './fake-comfy-memory.ts';

import type { EngineJob, EnginePostJob, LoaderTable } from '@onart/contracts';
import type { Engine, EngineOutputFile, EngineResult } from '@onart/core';
import type { FakeComfyMemory, FakeComfyMemoryOptions } from './fake-comfy-memory.ts';

interface GraphNode {
  readonly class_type: string;
  readonly inputs: Record<string, unknown>;
}
type Graph = Record<string, GraphNode | undefined>;

/** What a test learns of the fake engine. */
export interface FakeComfyEngine extends Engine {
  /** How often `ensureRunning` was asked (0 until a job needs the engine), how often it stopped, and whether its process is up (a start, a run or a hold brings it up, `stop` takes it down; `state` reads it). */
  readonly calls: { ensureRunning: number; stopped: number; up: boolean };
  /** The graph of every job it ran, in order. */
  readonly graphs: Graph[];
  /** Every post-processing job it ran, in order. */
  readonly posts: EnginePostJob[];
  /** Every warm-up (`system.load`) it was asked for, in order: it loads nothing and writes no file. */
  readonly warms: EngineJob[];
}

const sizeOfPng = (bytes: Buffer): { width: number; height: number } => ({
  width: bytes.readUInt32BE(16),
  height: bytes.readUInt32BE(20),
});

const num = (value: unknown): number => Number(value);

/**
 * What a graph of the Qwen adapter makes ComfyUI render: the empty latent's size, else the
 * `ImageScale`'s, else (an init of the right size) the init image's own, else (an edit) the
 * first ref at the area the encoder was told (`firstRefSize`).
 */
const renderedSize = (
  graph: Graph,
  sources: Map<string, Buffer>,
): { width: number; height: number } => {
  // Qwen's empty latent is node 6; a catalog (template) graph has its own ids, so the first empty latent in it is the one.
  const latent =
    graph['6'] ??
    Object.values(graph).find((node) => /^Empty.*Latent/.test(node?.class_type ?? ''));
  if (latent !== undefined) {
    return { width: num(latent.inputs.width), height: num(latent.inputs.height) };
  }
  const scale = graph['13'];
  if (scale !== undefined) {
    return { width: num(scale.inputs.width), height: num(scale.inputs.height) };
  }
  const imageOf = (node: string): Buffer => {
    const name = String(graph[node]?.inputs.image);
    return sources.get(name) ?? readFileSync(name);
  };
  if (graph['11'] !== undefined) {
    return sizeOfPng(imageOf('11'));
  }
  // a catalog graph that repaints an area keeps the start image's size and has no latent of its own: its first staged picture
  const staged = Object.entries(graph).find(
    ([, node]) => node?.class_type === 'LoadImage' && sources.has(String(node.inputs.image)),
  );
  if (staged !== undefined) {
    return sizeOfPng(imageOf(staged[0]));
  }
  return firstRefSize(sizeOfPng(imageOf('10')), num(graph['5']?.inputs.resolution));
};

/** Copies each input into the engine's `input\` folder under its content name, as the real engine's staging does. */
const copyIntoInput = (engineDir: string, inputs: EngineJob['inputs']): void => {
  for (const input of inputs) {
    mkdirSync(join(engineDir, 'input'), { recursive: true });
    copyFileSync(input.source, join(engineDir, 'input', input.name));
  }
};

/** Writes the flat PNG where the graph's `SaveImage` would and answers it as the node's output file. */
const writeSaved = (
  engineDir: string,
  graph: Graph,
  size: { width: number; height: number },
): EngineOutputFile => {
  const [outputNode, output] = Object.entries(graph).find(
    ([, node]) => node?.class_type === 'SaveImage',
  ) ?? ['9', graph['9']];
  const prefix = String(output?.inputs.filename_prefix);
  const path = join(engineDir, 'output', `${prefix}_00001_.png`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, flatPng(size.width, size.height));
  return { node: outputNode, path, folder: 'output' };
};

/** Writes a flat PNG into `tmp\temp\` for each `PreviewImage` node, where ComfyUI keeps previews, and answers them as the nodes' output files. */
const writePreviews = (
  engineDir: string,
  { jobId, graph }: { jobId: string; graph: Graph },
  size: { width: number; height: number },
): EngineOutputFile[] =>
  Object.entries(graph).flatMap(([node, one]) => {
    if (one?.class_type !== 'PreviewImage') {
      return [];
    }
    const path = join(engineDir, 'tmp', 'temp', `${jobId}_${node}_00001_.png`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, flatPng(size.width, size.height));
    return [{ node, path, folder: 'temp' as const }];
  });

/** The pictures of a job's inputs by name: the bytes a session job carries, else the file at its `source`. */
const bytesByName = (inputs: EngineJob['inputs']): Map<string, Buffer> =>
  new Map(
    inputs.map((input) => [input.name, Buffer.from(input.bytes ?? readFileSync(input.source))]),
  );

/** The result of a post-processing job: a flat PNG of the target size, in memory for a `session` job, else in `output\onart\`. */
const postResult = (engineDir: string, job: EnginePostJob): EngineResult => {
  const { width, height } = job.target;
  const done = { cachedNodes: [], durationMs: 3 };
  if (job.session === true) {
    return { outputs: [], picture: flatPng(width, height), ...done };
  }
  const path = join(engineDir, 'output', 'onart', `${job.jobId}_00001_.png`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, flatPng(width, height));
  return { outputs: [{ node: '6', path, folder: 'output' }], ...done };
};

/** The memory half of the engine port the fake memory gives (`FakeComfyMemory` without its `admit` and `clear`). */
const enginePortOf = (
  { parts, ownFiles, hold, offload, release, memory }: FakeComfyMemory,
  power: { up: boolean },
) => ({
  parts,
  ownFiles,
  hold: async (...args: Parameters<NonNullable<Engine['hold']>>) => {
    power.up = true;
    await hold(...args);
  },
  offload,
  release,
  memory,
});

/**
 * A test engine of kind `comfy` that does what the Qwen adapter's graph (or a catalog entry's) asks without ComfyUI
 * or a GPU: it reads the output size from the graph, writes a PNG of exactly that size where
 * `SaveImage` would (`<engineDir>\output\<filename_prefix>_00001_.png`) and reports the file.
 * It lets the server's tests drive the real Qwen adapter through the real pipeline. A
 * `postProcess` writes a flat PNG of the job's target size and records the job in `posts`. A job marked `session` (the
 * anonymous session's) stages nothing and writes nothing: its inputs are read from their bytes and the PNG comes back
 * as `EngineResult.picture`, as the real engine's memory nodes would give it. A warm-up job
 * (`system.load`) is recorded in `warms` and writes nothing. With `memory` the engine also names the parts of a graph
 * and holds them as records (`fake-comfy-memory.ts`: the world's Qwen is listed with its parts);
 */
export const makeFakeComfyEngine = (
  engineDir: string,
  memory?: FakeComfyMemoryOptions,
  loaders: LoaderTable = HELD_LOADERS,
): FakeComfyEngine => {
  const held = memory === undefined ? undefined : makeFakeComfyMemory(memory, loaders);
  const calls = { ensureRunning: 0, stopped: 0, up: false };
  const graphs: Graph[] = [];
  const posts: EnginePostJob[] = [];
  const warms: EngineJob[] = [];
  return {
    kind: 'comfy',
    ...(held === undefined ? {} : enginePortOf(held, calls)),
    calls,
    graphs,
    posts,
    warms,
    ensureRunning: () => {
      calls.ensureRunning += 1;
      calls.up = true;
      return Promise.resolve();
    },
    run: async (job: EngineJob, signal, onProgress) => {
      calls.up = true;
      if (job.warm === true) {
        warms.push(job);
        onProgress({ phase: 'loading', node: '1', nodeType: 'UNETLoader' });
        return { outputs: [], cachedNodes: [], durationMs: 3 };
      }
      await held?.admit(job, signal);
      const graph = job.payload as Graph;
      graphs.push(graph);
      const session = job.session === true;
      if (!session) {
        copyIntoInput(engineDir, job.inputs);
      }
      const size = renderedSize(graph, bytesByName(job.inputs));
      onProgress({ phase: 'running', step: 1, steps: 1 });
      const done = { cachedNodes: [], durationMs: 3 };
      return session
        ? { outputs: [], picture: flatPng(size.width, size.height), ...done }
        : {
            outputs: [
              writeSaved(engineDir, graph, size),
              ...writePreviews(engineDir, { jobId: job.jobId, graph }, size),
            ],
            ...done,
          };
    },
    postProcess: async (job: EnginePostJob, signal, onProgress) => {
      calls.up = true;
      posts.push(job);
      await held?.admit(job, signal);
      onProgress({ phase: 'running', step: 1, steps: 1 });
      return postResult(engineDir, job);
    },
    free: () => {
      held?.clear();
      return Promise.resolve();
    },
    stop: () => {
      held?.clear();
      calls.stopped += 1;
      calls.up = false;
      return Promise.resolve();
    },
    state: () => ({ kind: 'comfy', state: calls.up ? 'ready' : 'stopped', model: null }),
    // what the real engine removes of a job of the anonymous session from its folders; it keeps no history
    forget: (trace) => forgetJobFiles(engineDir, trace),
  };
};
