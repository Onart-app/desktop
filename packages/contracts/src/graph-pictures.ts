import { reachableFrom, scaleInput, softMaskLink, startAtStrength } from './graph-recipes.ts';
import { drawnSize, inputName } from './resolved-job.ts';

import type { ComfyGraph } from './adapter-object-info.ts';
import type { NodeIds } from './graph-recipes.ts';
import type { ModeInputs } from './manifest.ts';
import type { ResolvedImage, ResolvedJob } from './resolved-job.ts';
import type { PictureSlot, TemplateBindings } from './template-bindings.ts';

/** What the pictures of a template's own graph read of the job. */
export type PictureJob = Pick<
  ResolvedJob,
  'width' | 'height' | 'draw' | 'strength' | 'steps' | 'refs' | 'init' | 'mask' | 'images'
>;

/** What the pictures need beyond the job. */
export interface PictureOptions {
  /** What the mode takes (`modeInputs`). */
  readonly inputs: ModeInputs;
  /** The node ids the nodes added here take (`idsAbove`). */
  readonly ids: NodeIds;
}

/** The node numbers this module adds: past the recipes' own, so one graph never holds both. */
const FIT_NODE = 15;

/**
 * Writes the staged name of each picture into its `LoadImage` slot, in order. A slot with no picture left drops the optional inputs
 * its picture fed (`drop`), so the nodes only that picture reached fall out of the graph.
 * @throws {Error} for a slot that holds no picture and cannot be dropped.
 */
function fillSlots(
  graph: ComfyGraph,
  slots: readonly PictureSlot[],
  pictures: readonly ResolvedImage[],
  what: string,
): void {
  if (pictures.length > slots.length) {
    throw new Error(`the graph has no place for picture ${String(slots.length + 1)} of ${what}`);
  }
  slots.forEach((slot, index) => {
    const picture = pictures[index];
    if (picture !== undefined) {
      writeInput(graph, slot, inputName(picture));
    } else if (slot.drop === undefined) {
      throw new Error(`the graph cannot run without picture ${String(index + 1)} of ${what}`);
    } else {
      for (const input of slot.drop) {
        Reflect.deleteProperty(graph[input.node]?.inputs ?? {}, input.input);
      }
    }
  });
}

/** Writes one input of one node. */
function writeInput(graph: ComfyGraph, slot: { node: string; input: string }, value: string): void {
  const node = graph[slot.node];
  if (node === undefined) {
    throw new Error(`the graph has no node ${slot.node}`);
  }
  node.inputs[slot.input] = value;
}

/** Writes the references, the start picture and the named pictures into the `LoadImage` slots the bindings name. */
function fillPictures(graph: ComfyGraph, bindings: TemplateBindings, job: PictureJob): void {
  const { pictures } = bindings;
  fillSlots(graph, pictures?.refs ?? [], job.refs, 'references');
  if (pictures?.init !== undefined) {
    if (job.init === undefined) {
      throw new Error('the graph needs a start picture');
    }
    fillSlots(graph, [pictures.init], [job.init], 'the start picture');
  }
  for (const [name, slots] of Object.entries(bindings.images ?? {})) {
    fillSlots(graph, slots, job.images?.[name] ?? [], name);
  }
}

/** Points every input the graph reads the mask from at the soft mask of the job's mask file. */
function putSoftMask(
  graph: ComfyGraph,
  slots: readonly PictureSlot[],
  mask: ResolvedImage,
  ids: NodeIds,
): void {
  const soft = softMaskLink(graph, ids, mask);
  for (const slot of slots) {
    const holder = graph[slot.node];
    if (holder === undefined) {
      throw new Error(`the graph has no node ${slot.node}`);
    }
    holder.inputs[slot.input] = soft;
  }
}

/**
 * Lays a job's pictures on a template's own graph (an edit template as it converted, its `LoadImage` nodes wired in): the references,
 * the start picture and the named pictures go into their `LoadImage` slots, the mask file's soft mask replaces the mask inputs, a
 * start picture's strength lands on the sampler, and the picture the latent is made of is scaled to the size the job draws. What no
 * longer reaches the output is cut. Mutates `graph`; the caller wrote the prompt, size and files first.
 * @throws {Error} for a picture the graph has no place for, or a mode the graph cannot take.
 */
export function applyPictures(
  graph: ComfyGraph,
  bindings: TemplateBindings,
  job: PictureJob,
  options: PictureOptions,
): void {
  const { inputs, ids } = options;
  fillPictures(graph, bindings, job);
  if (inputs.mask && job.mask !== undefined) {
    putSoftMask(graph, bindings.pictures?.mask ?? [], job.mask, ids);
  }
  if (inputs.init && !inputs.mask && bindings.recipe?.strength !== undefined) {
    const strength = job.strength ?? inputs.strength ?? 1;
    startAtStrength(graph, bindings.recipe, { ids, steps: job.steps }, strength);
  }
  fitPictures(graph, bindings, job, ids);
  const keep = reachableFrom(graph, bindings.output);
  for (const id of Object.keys(graph).filter((one) => !keep.has(one))) {
    Reflect.deleteProperty(graph, id);
  }
}

/** Scales the picture the latent is made of to the drawn size, unless the start picture already has it. */
function fitPictures(
  graph: ComfyGraph,
  bindings: TemplateBindings,
  job: PictureJob,
  ids: NodeIds,
): void {
  const fit = bindings.pictures?.fit;
  if (fit === undefined) {
    return;
  }
  const drawn = drawnSize(job);
  const same = job.init?.width === drawn.width && job.init.height === drawn.height;
  if (!same) {
    scaleInput(graph, fit, { ...drawn, ids, n: FIT_NODE });
  }
}
