import { AREA_CHANNELS, featherSigma, MASK_BLUR_RADIUS } from './area-mask.ts';
import { inputName } from './resolved-job.ts';

import type { AreaChannel } from './area-mask.ts';
import type { AreaPicture } from './area-pictures.ts';
import type { ComfyGraph } from './adapter-object-info.ts';
import type { ModeInputs } from './manifest.ts';
import type { RecipeAnchors, TemplateSlot } from './template-bindings.ts';
import type { ResolvedImage, ResolvedJob } from './resolved-job.ts';

/**
 * What the graph recipes (`graph-recipes.ts`, `graph-detail.ts`) share: the run they act on, the way they add a node and read an
 * anchor, the strength and the soft mask. Sibling-internal: `index.ts` does not export it.
 */

/** A link to another node's output in ComfyUI's API format: `[nodeId, outputIndex]`. */
export type ComfyLink = readonly [string, number];

/**
 * The node id a recipe gives to its node number `n`. A recipe numbers its own nodes (`11` the start image, `301…317` the area edit,
 * `10 + 10·i` the references, `320…` and `400…` the detail areas); the hand-written adapter passes identity, so its graphs stay byte
 * for byte, and a catalog entry passes `idsAbove`.
 */
export type NodeIds = (n: number) => string;

/** What a recipe reads of the job. */
export type RecipeJob = Pick<
  ResolvedJob,
  | 'width'
  | 'height'
  | 'draw'
  | 'strength'
  | 'steps'
  | 'refs'
  | 'init'
  | 'mask'
  | 'detail'
  | 'remove'
  | 'feather'
>;

/** The nodes the output reaches, walking links backwards. */
export function reachableFrom(graph: ComfyGraph, output: string): Set<string> {
  const seen = new Set<string>();
  const queue = [output];
  while (queue.length > 0) {
    const id = queue.pop();
    const node = id === undefined ? undefined : graph[id];
    if (id === undefined || node === undefined || seen.has(id)) {
      continue;
    }
    seen.add(id);
    for (const value of Object.values(node.inputs)) {
      if (Array.isArray(value)) {
        queue.push((value as ComfyLink)[0]);
      }
    }
  }
  return seen;
}

/** How far the painted area grows (px, tapered corners) before it is feathered. */
export const MASK_GROW = 8;

/** The graph being edited, its anchors and the job: what every step of the recipes reads. */
export interface Run {
  readonly graph: ComfyGraph;
  readonly anchors: RecipeAnchors;
  readonly job: RecipeJob;
  readonly id: NodeIds;
  readonly inputs: ModeInputs;
  readonly areaSide: number | undefined;
  readonly grid: number | undefined;
  /** Asked for, the passes add a preview node for each picture and record it here, in the order they add them. */
  readonly pictures?: AreaPicture[] | undefined;
}

/** Where the preview nodes of the area pictures are numbered from: clear of the edit's 3xx, the areas' 4xx… and the remove pass's 7xxx. */
const PICTURES_FIRST = 9000;

/**
 * Previews `link` apart (`PreviewImage`, the next number from {@link PICTURES_FIRST}) and records it as `what`, when the run was asked
 * for pictures; otherwise changes nothing.
 */
export function keepPicture(run: Run, link: ComfyLink, what: Omit<AreaPicture, 'node'>): void {
  const { pictures } = run;
  if (pictures !== undefined) {
    const node = add(run, PICTURES_FIRST + pictures.length, 'PreviewImage', { images: link });
    pictures.push({ node, ...what });
  }
}

/** The output 0 of a node, as a link. */
export const refFor = (id: string): ComfyLink => [id, 0];

/** The part of a run that adds nodes: the graph and its numbering. */
export type Builder = Pick<Run, 'graph' | 'id'>;

/** Adds a node under its number and returns its id. */
export function add(
  run: Builder,
  n: number,
  class_type: string,
  inputs: ComfyGraph[string]['inputs'],
): string {
  const id = run.id(n);
  run.graph[id] = { class_type, inputs };
  return id;
}

/** The node a slot names; a stored graph that lacks it is a bug of whoever wrote the anchors. */
export function nodeOf(run: Builder, slot: Pick<TemplateSlot, 'node'>): ComfyGraph[string] {
  const node = run.graph[slot.node];
  if (node === undefined) {
    throw new Error(`the graph has no node ${slot.node}`);
  }
  return node;
}

/** Points the sampler at another latent. */
export function useLatent(run: Run, latent: ComfyLink): void {
  nodeOf(run, run.anchors.latent).inputs[run.anchors.latent.input] = latent;
}

/** The link of the VAE the anchors name. */
export const vaeLink = (run: Run): ComfyLink => [run.anchors.vae.node, run.anchors.vae.output];

/** The link the output reads its picture from: the decode's, before a recipe changes it. */
export function pictureLink(run: Run): ComfyLink {
  const value = nodeOf(run, run.anchors.picture).inputs[run.anchors.picture.input];
  if (!Array.isArray(value)) {
    throw new Error(`the output ${run.anchors.picture.node} reads no picture`);
  }
  return value as ComfyLink;
}

/** What {@link setStrengthOn} reads: the graph, its numbering, the strength anchor and the job's step count. */
export interface StrengthRun extends Builder {
  readonly anchors: Pick<RecipeAnchors, 'strength'>;
  readonly steps: number;
  /** The number of the node a split is added as: one chain of the graph per number (default 14). */
  readonly splitAs?: number;
}

/**
 * Starts the sampler at a strength: a literal `denoise` is written, a SIGMAS link is split where only the last fraction of the
 * schedule is kept (`SplitSigmasDenoise`, its second output), and a `KSamplerAdvanced` chain starts at step steps · (1 − strength).
 * A strength of 1 is the whole schedule, which `sigmas` already is.
 */
export function setStrengthOn(run: StrengthRun, strength: number): void {
  const { strength: anchor } = run.anchors;
  if (anchor === undefined) {
    throw new Error('the graph has no place for a strength');
  }
  const { inputs } = nodeOf(run, anchor);
  if (anchor.by === 'denoise') {
    inputs[anchor.input] = strength;
  } else if (anchor.by === 'startAt') {
    inputs[anchor.input] = Math.min(run.steps - 1, Math.round(run.steps * (1 - strength)));
  } else if (strength < 1) {
    const split = add(run, run.splitAs ?? 14, 'SplitSigmasDenoise', {
      sigmas: inputs[anchor.input] as ComfyLink,
      denoise: strength,
    });
    inputs[anchor.input] = [split, 1];
  }
}

/**
 * The soft mask (nodes `first`…`first + 5`: 304–309 for the area edit, 320–325 for the detail areas): the mask file's channel of the
 * kind (red 255 = repaint; `LoadImage` rather than `LoadImageMask`, so a session graph keeps working and the read is the very same
 * channel), grown by `MASK_GROW` and feathered by a gaussian blur of `radius` px (default `MASK_BLUR_RADIUS`). Returns the MASK
 * link, where 1 means change, and the feathered picture (`ImageBlur`) a boxed frame lays at its place.
 */
export function addSoftMask(
  run: Builder,
  mask: ResolvedImage,
  of: {
    readonly channel: AreaChannel;
    readonly first: number;
    readonly radius?: number | undefined;
  } = {
    channel: AREA_CHANNELS.edit,
    first: 304,
  },
): { mask: ComfyLink; feathered: ComfyLink } {
  const { channel, first, radius = MASK_BLUR_RADIUS } = of;
  const file = add(run, first, 'LoadImage', { image: inputName(mask) });
  const area = add(run, first + 1, 'ImageToMask', { image: refFor(file), channel });
  const grown = add(run, first + 2, 'GrowMask', {
    mask: refFor(area),
    expand: MASK_GROW,
    tapered_corners: true,
  });
  const picture = add(run, first + 3, 'MaskToImage', { mask: refFor(grown) });
  const feathered = add(run, first + 4, 'ImageBlur', {
    image: refFor(picture),
    blur_radius: radius,
    sigma: featherSigma(radius),
  });
  const soft = add(run, first + 5, 'ImageToMask', { image: refFor(feathered), channel: 'red' });
  return { mask: refFor(soft), feathered: refFor(feathered) };
}
