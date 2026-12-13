import { addDetail, samplingPath } from './graph-detail.ts';
import { addFix, addRemove } from './graph-inpaint.ts';
import {
  add,
  addSoftMask,
  nodeOf,
  reachableFrom,
  refFor,
  setStrengthOn,
  useLatent,
  vaeLink,
} from './graph-recipe-kit.ts';
import { firstRefSize } from './manifest.ts';
import { drawnSize, inputName } from './resolved-job.ts';

import type { ComfyGraph } from './adapter-object-info.ts';
import type { AreaPicture } from './area-pictures.ts';
import type { Builder, ComfyLink, NodeIds, RecipeJob, Run } from './graph-recipe-kit.ts';
import type { ModeInputs } from './manifest.ts';
import type { RecipeAnchors, TemplateSlot } from './template-bindings.ts';
import type { RemoveSource } from './graph-inpaint.ts';
import type { ResolvedImage, ResolvedJob } from './resolved-job.ts';
import type { Device } from './adapter.ts';

export { reachableFrom } from './graph-recipe-kit.ts';
export type { NodeIds, RecipeJob } from './graph-recipe-kit.ts';

/** The identity numbering: node number `n` is the id `"n"`. */
export const IDENTITY_IDS: NodeIds = String;

/** The first node id above every top-level id of the graph (a subgraph's inner node `a:b` counts as `a`). */
const nextIdAbove = (graph: ComfyGraph): number =>
  Object.keys(graph).reduce((top, id) => Math.max(top, Number(id.split(':')[0]) + 1), 1);

/** The numbering of a catalog entry's graph: the node numbers count up from the next thousand above its top id. */
export function idsAbove(graph: ComfyGraph): NodeIds {
  const base = Math.ceil(nextIdAbove(graph) / 1000) * 1000;
  return (n) => String(base + n);
}

/**
 * The `resolution` of a reference encoder when the sampler starts on an empty latent: the side of the square whose area the node
 * resizes references to. The job's geometric mean side on the node's `step`, so a square job passes its side as the picture's
 * size.
 */
export function encoderResolution(width: number, height: number, step: number): number {
  return Math.max(step, Math.round(Math.sqrt(width * height) / step) * step);
}

/**
 * The side of the square an edit on the first reference's own proportion lays its area on: the request's `areaSide`, else the long
 * side of the job's profile; `undefined` for a profile the manifest lacks.
 */
export function areaSideOf(
  job: Pick<ResolvedJob, 'areaSide' | 'profile'>,
  profiles: Readonly<Record<string, { readonly longSide: number }>>,
): number | undefined {
  return job.areaSide ?? profiles[job.profile]?.longSide;
}

/** What a recipe needs beyond the job. */
export interface RecipeOptions {
  /** What the mode takes (`modeInputs`): it says which recipes run. */
  readonly inputs: ModeInputs;
  /** The node ids the recipes take. */
  readonly ids: NodeIds;
  /** {@link areaSideOf}: needed by an edit on the first reference's proportion; the working size of a detail area. */
  readonly areaSide?: number | undefined;
  /** The grid the model's sizes lie on (its `limits.multipleOf`): a detail area is enlarged to a multiple of it. */
  readonly grid?: number | undefined;
  /** The template's positive prompt slots (`bindings.positive` first, then `positiveAlso`): where a detail area's own text is written. */
  readonly texts?: readonly TemplateSlot[] | undefined;
  /** Asked for, the area passes preview what they drew and the list is filled with those pictures (`PreviewImage` nodes, from 9000). */
  readonly pictures?: AreaPicture[] | undefined;
}

/**
 * Starts the sampler of a graph at a strength, through the anchor the binder found (see `setStrengthOn`); the recipe's own
 * numbering `ids` names the node a split adds.
 */
export function startAtStrength(
  graph: ComfyGraph,
  anchors: Pick<RecipeAnchors, 'strength'>,
  at: { readonly ids: NodeIds; readonly steps: number },
  strength: number,
): void {
  setStrengthOn({ graph, id: at.ids, anchors, steps: at.steps }, strength);
}

/** A picture scaled to a size (`ImageScale`, lanczos, centred crop) as node number `n`; returns its output. */
function centerScaled(
  run: Builder,
  n: number,
  image: ComfyLink,
  size: { readonly width: number; readonly height: number },
): ComfyLink {
  return refFor(
    add(run, n, 'ImageScale', {
      image,
      upscale_method: 'lanczos',
      width: size.width,
      height: size.height,
      crop: 'center',
    }),
  );
}

/**
 * Scales the picture an input of a graph holds to the size the job draws, so a graph that makes its latent from a picture gives the
 * frame the size the job records. The scale is node number `n` of `ids`.
 * @throws {Error} when the input holds no link.
 */
export function scaleInput(
  graph: ComfyGraph,
  at: { readonly node: string; readonly input: string },
  to: {
    readonly width: number;
    readonly height: number;
    readonly ids: NodeIds;
    readonly n: number;
  },
): void {
  const holder = nodeOf({ graph, id: to.ids }, at);
  const source = holder.inputs[at.input];
  if (!Array.isArray(source)) {
    throw new Error(`the graph has no picture at ${at.node}.${at.input}`);
  }
  holder.inputs[at.input] = centerScaled({ graph, id: to.ids }, to.n, source as ComfyLink, to);
}

/**
 * The start image: `LoadImage` → `ImageScale` when its size differs from the job's draw box (lanczos, crop center, so the output has
 * the size the frame records and "detail" from a smaller sketch works) → `VAEEncode` → the sampler's latent, at `strength`.
 */
function addInit(run: Run, init: ResolvedImage, strength: number): void {
  const picture = add(run, 11, 'LoadImage', { image: inputName(init) });
  let pixels = refFor(picture);
  const drawn = drawnSize(run.job);
  if (init.width !== drawn.width || init.height !== drawn.height) {
    pixels = centerScaled(run, 13, pixels, drawn);
  }
  useLatent(run, refFor(add(run, 12, 'VAEEncode', { pixels, vae: vaeLink(run) })));
  setStrengthOn({ ...run, steps: run.job.steps }, strength);
}

/**
 * The soft mask of a mask file added to a graph (see `addSoftMask`): returns the MASK link, where 1 means change, for a graph
 * that takes its mask in an input of its own.
 */
export function softMaskLink(graph: ComfyGraph, ids: NodeIds, mask: ResolvedImage): ComfyLink {
  return addSoftMask({ graph, id: ids }, mask).mask;
}

/**
 * The references as `LoadImage` nodes 10, 20, … into the encoder's picture slots, plus the VAE. `taken` slots are already filled
 * (inpainting puts the base in the first).
 */
function addRefs(run: Run, taken: number): void {
  const { refs } = run.anchors;
  if (refs === undefined) {
    throw new Error('the graph has no picture slots for references');
  }
  const encoder = nodeOf(run, refs);
  run.job.refs.forEach((ref, index) => {
    const slot = refs.slots[index + taken];
    if (slot === undefined) {
      throw new Error(`the encoder ${refs.node} has no picture slot ${String(index + taken + 1)}`);
    }
    encoder.inputs[slot] = refFor(
      add(run, 10 + 10 * index, 'LoadImage', { image: inputName(ref) }),
    );
  });
  if (refs.vae !== undefined) {
    encoder.inputs[refs.vae] = vaeLink(run);
  }
}

/** Where the sampler's latent comes from. */
type LatentSource = 'empty' | 'encoder' | 'init' | 'mask';

/**
 * Whether the mode repaints the masked area of its init image. A mask of detail areas alone (`detail.alone`) repaints nothing: the
 * detail pass starts on the init's own pixels, as in a mode with no mask.
 */
const repaintsMask = (run: Run): boolean => run.inputs.mask && run.job.detail?.alone !== true;

/**
 * Where the sampler starts. A mode with an init image starts on its encoded pixels (with a mask, noised); an edit on the first
 * reference's proportion starts on the encoder's own latent, which the node sizes to that proportion at the area (`firstRefSize`),
 * while the job has that size: the graph of every edit that asked no shape. Once core resolved another one (a ratio or a size the
 * request chose) it samples an empty latent of the job's size, the graph of a reference job.
 */
function latentSource(run: Run): LatentSource {
  const { inputs } = run;
  if (inputs.init) {
    return repaintsMask(run) ? 'mask' : 'init';
  }
  const first = run.job.refs[0];
  if (inputs.size !== 'firstRef' || run.anchors.refs?.latent === undefined || first === undefined) {
    return 'empty';
  }
  if (run.areaSide === undefined) {
    throw new Error(
      'an edit on the first reference needs the side of its area: a size in the request or a known profile',
    );
  }
  const own = firstRefSize(first, run.areaSide, inputs.grid);
  const { draw, width, height } = run.job;
  return draw === undefined && own.width === width && own.height === height ? 'encoder' : 'empty';
}

/** The encoder's `resolution`: the edit's area side, 0 (each image at its own size) for inpainting, else the job's own side. */
function writeResolution(run: Run, source: LatentSource): void {
  const { refs } = run.anchors;
  if (refs?.resolution === undefined) {
    return;
  }
  const drawn = drawnSize(run.job);
  let value = encoderResolution(drawn.width, drawn.height, refs.resolution.step);
  if (source === 'mask') {
    value = 0;
  } else if (source === 'encoder' && run.areaSide !== undefined) {
    value = run.areaSide;
  }
  nodeOf(run, refs).inputs[refs.resolution.input] = value;
}

/**
 * The area edit and the remove pass before it, and the output pointed at the last of them. The remove pass is added when the job has
 * one (`removal` holds what it copies); a remove pass with no edit areas after it is the whole job, and the template's own sampler,
 * which feeds nothing, is cut with the rest. Returns the pixels the last pass encoded.
 */
function repaintAreas(
  run: Run,
  at: { readonly init: ResolvedImage; readonly mask: ResolvedImage },
  removal: RemoveSource | undefined,
): ComfyLink {
  const { remove } = run.job;
  const removed =
    remove === undefined || removal === undefined
      ? undefined
      : addRemove(run, { ...at, prompt: remove.prompt }, removal);
  const fixed = remove?.fix === false ? undefined : addFix(run, { ...at, after: removed?.picture });
  const last = fixed ?? removed;
  if (last === undefined) {
    throw new Error('the area edit left no picture');
  }
  nodeOf(run, run.anchors.picture).inputs[run.anchors.picture.input] = last.picture;
  if (fixed !== undefined) {
    setStrengthOn({ ...run, steps: run.job.steps }, 1);
  }
  return last.pixels;
}

/**
 * Points the sampler at its start: the encoded start image, the repainted base, or the encoder's own latent. Returns the base's
 * pixels, which an area edit puts in the encoder's first picture slot.
 */
function startOn(
  run: Run,
  source: LatentSource,
  removal: RemoveSource | undefined,
): ComfyLink | undefined {
  const { init, mask } = run.job;
  const { refs } = run.anchors;
  if (source === 'mask' && init !== undefined && mask !== undefined) {
    return repaintAreas(run, { init, mask }, removal);
  }
  // detail areas of a mode with no area edit start from the picture itself: the sampler's own start is no part of the graph
  if (source === 'init' && init !== undefined && run.job.detail === undefined) {
    addInit(run, init, run.job.strength ?? run.inputs.strength ?? 1);
  } else if (source === 'encoder' && refs?.latent !== undefined) {
    useLatent(run, [refs.node, refs.latent]);
  }
  return undefined;
}

/** The references, after the base an area edit puts in the first slot. */
function fillRefs(run: Run, base: ComfyLink | undefined): void {
  if (run.inputs.refs.max === 0) {
    return;
  }
  const { refs } = run.anchors;
  if (base !== undefined && refs !== undefined) {
    nodeOf(run, refs).inputs[refs.slots[0] ?? ''] = base;
  }
  addRefs(run, base === undefined || refs === undefined ? 0 : 1);
}

/** What a mode takes the job must carry; a job without it is a bug upstream (core's `validateRequest` rules it out). */
function checkJob(inputs: ModeInputs, job: RecipeJob): void {
  if (inputs.refs.min > 0 && job.refs.length === 0) {
    throw new Error('the mode needs at least one ref');
  }
  if (inputs.mask && (job.init === undefined || job.mask === undefined)) {
    throw new Error('the mode needs an init image and a mask');
  }
  if (inputs.init && job.init === undefined) {
    throw new Error('the mode needs an init image');
  }
  checkAreas(inputs, job);
}

/** The areas of a job against its mode: detail and remove areas are cut from an init image and painted in a mask. */
function checkAreas(inputs: ModeInputs, job: RecipeJob): void {
  if (job.remove !== undefined && !(inputs.mask && job.init !== undefined)) {
    throw new Error('remove areas need a mode with an init image and a mask');
  }
  if (
    job.detail !== undefined &&
    !(inputs.init && job.init !== undefined && job.mask !== undefined)
  ) {
    throw new Error('detail areas need a mode with an init image, and the init image and a mask');
  }
}

/**
 * Changes a template's graph into the mode's: the recipes, read from what the mode takes (`options.inputs`) and where the graph's
 * anchors are, never from a mode's name.
 *
 * - An init image (`init`) is encoded into the sampler's latent at the job's strength (`strength`, else the mode's).
 * - An init image with a mask (`mask`) is repainted through the soft mask and pasted back over the base.
 * - Remove areas (`remove`, in a mode with a mask) are repainted first, from the mask's blue channel by a copy of the sampler with its
 *   own text; the area edit then repaints the red channel on that result.
 * - Detail areas (`detail`, in a mode that takes an init image) are redrawn at the model's working size one by one on the edit's
 *   result, or on the start image alone when the mode has no area edit or the mask holds no area for it (`detail.alone`, `addDetail`).
 * - References fill the encoder's picture slots; with the first one's proportion (`size: firstRef`) the encoder's own latent
 *   starts the sampler while the job has its size.
 * - An encoder with a `resolution` gets the job's side on its step.
 *
 * What no longer reaches the output is cut. Mutates `graph`; the caller writes the prompt, size and files first.
 */
export function applyRecipes(
  graph: ComfyGraph,
  anchors: RecipeAnchors,
  job: RecipeJob,
  options: RecipeOptions,
): void {
  checkJob(options.inputs, job);
  const run: Run = {
    graph,
    anchors,
    job,
    id: options.ids,
    inputs: options.inputs,
    areaSide: options.areaSide,
    grid: options.grid,
    pictures: options.pictures,
  };
  const source = latentSource(run);
  writeResolution(run, source);
  const path = job.detail === undefined && job.remove === undefined ? undefined : samplingPath(run);
  const base = startOn(
    run,
    source,
    path === undefined ? undefined : { path, texts: options.texts ?? [] },
  );
  // the pictures go in first: a detail area's own conditioning is a copy of the encoder and keeps the references
  fillRefs(run, base);
  if (job.detail !== undefined && path !== undefined) {
    // the area edit's base takes the encoder's first picture slot
    addDetail(run, job.detail, path, { texts: options.texts, from: Number(base !== undefined) });
  }
  if (source !== 'empty') {
    const keep = reachableFrom(graph, anchors.picture.node);
    for (const { node } of options.pictures ?? []) {
      reachableFrom(graph, node).forEach((id) => keep.add(id));
    }
    for (const id of Object.keys(graph).filter((one) => !keep.has(one))) {
      Reflect.deleteProperty(graph, id);
    }
  }
}

/** Runs the text encoder on the processor when the placement says so: only `CLIPLoader`-like loaders with a `device` input have a place. */
export function placeTextEncoder(graph: ComfyGraph, anchors: RecipeAnchors, device: Device): void {
  const { device: slot } = anchors;
  const node = slot === undefined ? undefined : graph[slot.node];
  if (slot !== undefined && node !== undefined && device === 'cpu') {
    node.inputs[slot.input] = 'cpu';
  }
}
