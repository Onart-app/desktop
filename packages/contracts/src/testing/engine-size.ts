import { inputName, jobImages } from '../resolved-job.ts';

import type { ComfyGraph } from '../adapter-object-info.ts';
import type { RecipeAnchors } from '../template-bindings.ts';
import type { ResolvedImage, ResolvedJob } from '../resolved-job.ts';

/** A width × height, in pixels. */
export interface EngineSize {
  readonly width: number;
  readonly height: number;
}

/** Python's `round()`: halves go to the even neighbour (`Math.round` rounds them up). */
function pythonRound(value: number): number {
  const floor = Math.floor(value);
  if (value - floor === 0.5) {
    return floor % 2 === 0 ? floor : floor + 1;
  }
  return Math.round(value);
}

/**
 * The latent size a reference encoder returns for a first reference, as ComfyUI's node computes it: with `resolution > 0`,
 * `width = round(sqrt(resolution² · ratio) / step) · step`, `height = round(sqrt(resolution² / ratio) / step) · step` for
 * `ratio = ref width / ref height`, each at least one step; with 0 the ref's own size on the grid. The decoded image has this
 * size. Python rounding, no GPU: a model of the node, kept apart from `firstRefSize` so a test can tell the two apart.
 */
export function encoderLatentSize(ref: EngineSize, resolution: number, step: number): EngineSize {
  const grid = (side: number): number => Math.max(step, pythonRound(side / step) * step);
  if (resolution <= 0) {
    return { width: grid(ref.width), height: grid(ref.height) };
  }
  const ratio = ref.width / ref.height;
  return {
    width: grid(Math.sqrt(resolution * resolution * ratio)),
    height: grid(Math.sqrt((resolution * resolution) / ratio)),
  };
}

/** The `LoadImage` node's image among the job's refs, init and mask, by its staged name. */
function imageOf(graph: ComfyGraph, id: string, job: ResolvedJob): ResolvedImage {
  const name = graph[id]?.inputs.image;
  const found = jobImages(job).find((image) => inputName(image) === name);
  if (found === undefined) {
    throw new Error(`node ${id} loads ${String(name)}, which is none of the job's images`);
  }
  return found;
}

/** The node id a link points to. */
function source(link: unknown): string {
  if (!Array.isArray(link) || typeof link[0] !== 'string') {
    throw new Error('expected a link');
  }
  return link[0];
}

/** The size of the picture a node outputs, followed through `JoinImageWithAlpha` to its `LoadImage`. */
function baseSize(graph: ComfyGraph, id: string, job: ResolvedJob): EngineSize {
  const node = graph[id];
  if (node?.class_type === 'JoinImageWithAlpha') {
    return baseSize(graph, source(node.inputs.image), job);
  }
  const { width, height } = imageOf(graph, id, job);
  return { width, height };
}

/** The size of the pixels `VAEEncode` takes: `ImageScale` states it, `ImagePadForOutpaint` adds its margins to its image, a `LoadImage` is the image's own. */
function pixelsSize(graph: ComfyGraph, id: string, job: ResolvedJob): EngineSize {
  const node = graph[id];
  if (node?.class_type === 'ImageScale') {
    return { width: Number(node.inputs.width), height: Number(node.inputs.height) };
  }
  if (node?.class_type === 'ImagePadForOutpaint') {
    const base = baseSize(graph, source(node.inputs.image), job);
    return {
      width: base.width + Number(node.inputs.left) + Number(node.inputs.right),
      height: base.height + Number(node.inputs.top) + Number(node.inputs.bottom),
    };
  }
  return baseSize(graph, id, job);
}

/** The size the encoder gives its latent from its first reference, by the order of its picture slots (1024 × 1024 with none). */
function encoderSize(
  graph: ComfyGraph,
  refs: NonNullable<RecipeAnchors['refs']>,
  job: ResolvedJob,
): EngineSize {
  const inputs = graph[refs.node]?.inputs ?? {};
  const slot = refs.slots.find((one) => inputs[one] !== undefined);
  if (slot === undefined) {
    return { width: 1024, height: 1024 };
  }
  const first = imageOf(graph, source(inputs[slot]), job);
  return encoderLatentSize(
    first,
    Number(inputs[refs.resolution?.input ?? '']),
    refs.resolution?.step ?? 1,
  );
}

/**
 * The size of the latent the sampler starts on, followed to its source: the size the engine draws, which an inpaint cuts back to the
 * base before it pastes. A node with a width and a height states it, the reference encoder sizes it from its first reference
 * (`encoderLatentSize`), `VAEEncode` takes the size of the pixels it encodes. Models the nodes the recipes use and nothing else; an
 * unknown source throws.
 */
export function latentSize(
  graph: ComfyGraph,
  job: ResolvedJob,
  anchors: RecipeAnchors,
): EngineSize {
  const sampler = graph[anchors.latent.node];
  if (sampler === undefined) {
    throw new Error('no sampler');
  }
  const noised = graph[source(sampler.inputs[anchors.latent.input])];
  // a noise mask leaves the latent's size as it was
  const node =
    noised?.class_type === 'SetLatentNoiseMask' ? graph[source(noised.inputs.samples)] : noised;
  if (node === undefined) {
    throw new Error('the latent has no source');
  }
  const { refs } = anchors;
  if (refs !== undefined && graph[refs.node] === node) {
    return encoderSize(graph, refs, job);
  }
  if (node.class_type === 'VAEEncode') {
    return pixelsSize(graph, source(node.inputs.pixels), job);
  }
  if (typeof node.inputs.width === 'number' && typeof node.inputs.height === 'number') {
    return { width: node.inputs.width, height: node.inputs.height };
  }
  throw new Error(`the latent comes from ${node.class_type}, which is not modelled`);
}

/**
 * The size ComfyUI renders for a built graph: {@link latentSize}, except that a graph that pastes the decode back over its base
 * (`ImageCompositeMasked`, inpainting) renders the base's own size: the destination is the frame.
 */
export function renderedSize(
  graph: ComfyGraph,
  job: ResolvedJob,
  anchors: RecipeAnchors,
): EngineSize {
  const saved = graph[source(graph[anchors.picture.node]?.inputs[anchors.picture.input])];
  return saved?.class_type === 'ImageCompositeMasked'
    ? baseSize(graph, source(saved.inputs.destination), job)
    : latentSize(graph, job, anchors);
}
