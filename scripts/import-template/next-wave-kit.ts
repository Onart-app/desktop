/**
 * Test support of the next-wave graph tests: the engine's whole node list, the text-to-image base of `simpleT2i` with a shape of a
 * real template cut into it, and what the run-time build does with such a workflow (convert, bind, ask the node list).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { checkGraph } from '../../packages/contracts/src/index.ts';
import { bindGraph, convertWorkflow } from '../../packages/core/src/template-catalog/index.ts';
import { node, simpleT2i, workflow } from './testing.ts';

import type { ComfyGraph, ObjectInfoFixture } from '../../packages/contracts/src/index.ts';
import type { UiNode, UiWorkflow } from '../../packages/core/src/template-catalog/index.ts';

/** The engine's whole node list: what the run-time build reads. */
export const nodeList = JSON.parse(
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

/** What the run-time build does with a workflow: convert, bind, and ask the node list whether the engine runs the graph. */
export function built(ui: UiWorkflow, fixture: ObjectInfoFixture = nodeList) {
  const converted = convertWorkflow(ui, fixture);
  if (!converted.ok) {
    throw new Error(JSON.stringify(converted.refusals));
  }
  const bound = bindGraph(converted.value, fixture.specs);
  if (!bound.ok) {
    throw new Error(JSON.stringify(bound.refusals));
  }
  const { graph, files } = bound.value;
  const named = files.map((one) => `${graph[one.node]?.class_type ?? ''}.${one.input}`);
  const issues = checkGraph(graph, fixture.specs, {
    runtimeChoices: new Set([...named, 'LoadImage.image']),
  });
  return { ...bound.value, warnings: converted.value.warnings ?? [], issues };
}

/** The base workflow with `nodes` added (one with a base node's id replaces it) and the links `drop` replaced by `links`. */
export function cut(
  nodes: readonly UiNode[],
  links: readonly (readonly unknown[])[],
  drop: number[] = [],
): UiWorkflow {
  const base = simpleT2i();
  const kept = (base.nodes ?? []).filter((one) => !nodes.some((added) => added.id === one.id));
  const baseLinks = (base.links ?? []) as readonly (readonly unknown[])[];
  return workflow(
    [...kept, ...nodes],
    [...baseLinks.filter((one) => !drop.includes(one[0] as number)), ...links],
  );
}

/** The graph of the base workflow itself. */
export const BASE: ComfyGraph = {
  '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'base.safetensors' } },
  '2': { class_type: 'CLIPTextEncode', inputs: { text: 'a positive prompt', clip: ['1', 1] } },
  '3': { class_type: 'CLIPTextEncode', inputs: { text: 'a negative prompt', clip: ['1', 1] } },
  '4': {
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
  },
  '5': { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
  '6': { class_type: 'VAEDecode', inputs: { samples: ['4', 0], vae: ['1', 2] } },
  '7': { class_type: 'SaveImage', inputs: { images: ['6', 0], filename_prefix: 'out' } },
};

/** The base graph with some nodes changed or added (`undefined` removes one). */
export const graphWith = (changes: Record<string, ComfyGraph[string] | undefined>): ComfyGraph =>
  Object.fromEntries(
    Object.entries({ ...BASE, ...changes }).filter(([, one]) => one !== undefined),
  ) as ComfyGraph;

/** The main sampler's node with some inputs changed. */
export const sampler = (over: Record<string, unknown>): ComfyGraph[string] => ({
  class_type: 'KSampler',
  inputs: { ...BASE['4']?.inputs, ...over } as ComfyGraph[string]['inputs'],
});

/** A `LoadImage` node of the workflow, and its node in the graph. */
export const picture = (id: number, mode = 0): UiNode =>
  node(id, 'LoadImage', ['pic.png', 'image'], { mode });
export const LOAD = { class_type: 'LoadImage', inputs: { image: 'pic.png' } };
