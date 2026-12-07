/**
 * The mode of a template that takes pictures, read from its bindings and graph alone: what the graph takes is what the
 * mode offers, and no model is named. One graph is one mode; its name is only a label (the panel reads a mode's inputs), chosen
 * from what it takes.
 */
import { modeInputs } from '@onart/contracts';

import { CUT_INPUT_BOXES, CUT_INPUTS } from './fold.ts';

import type { ComfyGraph, ManifestMode, PictureSlot, TemplateBindings } from '@onart/contracts';

/** The strength a start picture's mode offers: the template's own `denoise`, else the whole schedule. */
function strengthOf(graph: ComfyGraph, bindings: TemplateBindings): number | undefined {
  const anchor = bindings.recipe?.strength;
  if (anchor === undefined) {
    return undefined;
  }
  const value = anchor.by === 'denoise' ? graph[anchor.node]?.inputs[anchor.input] : 1;
  return typeof value === 'number' ? value : 1;
}

/**
 * Whether the size comes from a picture: a size input read with `GetImageSize`, or the picture the latent is made of (the sampler
 * starts on a latent no size input sets).
 */
const sizeFromPicture = (graph: ComfyGraph, bindings: TemplateBindings): boolean =>
  bindings.pictures?.fit !== undefined ||
  bindings.size.length === 0 ||
  bindings.size.some((size) =>
    [size.width, size.height].some((input) => Array.isArray(graph[size.node]?.inputs[input])),
  );

/**
 * The layout boxes a graph takes: its prompt is an input the converter cut from a box loop (`CUT_INPUTS`), which a request's boxes
 * fill as a caption (`layoutCaption`); the limit is the loop's own (`CUT_INPUT_BOXES`). Nothing for any other graph.
 */
export function boxesOf(
  graph: ComfyGraph,
  bindings: Pick<TemplateBindings, 'positive'>,
): Pick<ManifestMode, 'boxes'> {
  const { node, input } = bindings.positive;
  const cls = graph[node]?.class_type ?? '';
  const limit = CUT_INPUTS[cls] === input ? CUT_INPUT_BOXES[cls] : undefined;
  return limit === undefined ? {} : { boxes: limit };
}

/** The conventional name and label of a mode by what it takes. */
function nameOf(taken: ReturnType<typeof modeInputs>): { name: string; label: string } {
  if (taken.mask) {
    return { name: 'inpaint', label: 'Edit an area' };
  }
  if (taken.init) {
    return { name: 'img2img', label: 'Image to image' };
  }
  if (taken.refs.max > 0) {
    return taken.size === 'firstRef'
      ? { name: 'edit', label: 'Edit' }
      : { name: 'ref', label: 'References' };
  }
  const [first = 'image'] = Object.keys(taken.images).toSorted();
  return { name: first, label: first.charAt(0).toUpperCase() + first.slice(1) };
}

/** The slots' range: at least those a job cannot leave out, at most all of them. */
const rangeOf = (slots: readonly PictureSlot[]): { min: number; max: number } => ({
  min: slots.filter((one) => one.drop === undefined).length,
  max: slots.length,
});

/** The pictures the mode takes: references, and the named inputs. */
function takenPictures(
  refs: readonly PictureSlot[],
  named: Readonly<Record<string, readonly PictureSlot[]>>,
): Pick<ManifestMode, 'refs' | 'images'> {
  return {
    ...(refs.length === 0 ? {} : { refs: rangeOf(refs) }),
    ...(Object.keys(named).length === 0
      ? {}
      : {
          images: Object.fromEntries(
            Object.entries(named).map(([name, slots]) => [name, rangeOf(slots)]),
          ),
        }),
  };
}

/** What a start picture brings to the mode: the picture, the mask beside it, and the strength when there is no mask. */
function startOf(
  graph: ComfyGraph,
  bindings: TemplateBindings,
): Pick<ManifestMode, 'init' | 'mask' | 'strength'> {
  const { init, mask } = bindings.pictures ?? {};
  if (init === undefined) {
    return {};
  }
  if (mask !== undefined) {
    return { init: true, mask: true };
  }
  const strength = strengthOf(graph, bindings);
  return { init: true, ...(strength === undefined ? {} : { strength }) };
}

type Taken = ReturnType<typeof takenPictures>;
type Start = ReturnType<typeof startOf>;

/** Where the frame's size comes from: a start picture's own, or a reference's proportion when the graph reads its size from a picture. */
function sizeOf(
  taken: Taken,
  start: Start,
  at: { graph: ComfyGraph; bindings: TemplateBindings },
): ManifestMode['size'] {
  if (start.init === true) {
    return 'init';
  }
  return taken.refs !== undefined && sizeFromPicture(at.graph, at.bindings)
    ? 'firstRef'
    : undefined;
}

/** Whether the pictures the mode takes are style pictures alone: a graph with no text to write. */
const stylesOnly = (taken: Taken, start: Start): boolean =>
  taken.refs === undefined &&
  start.init === undefined &&
  Object.keys(taken.images ?? {}).every((name) => name === 'style');

/**
 * The mode a template's graph and bindings make, with its name; `undefined` for a graph that takes no picture. References take
 * as many as the graph has slots and at least those it cannot run without; the start picture sizes the frame by its own size, a
 * reference by the first one's proportion when the graph reads its size from a picture; a graph whose only pictures are style
 * pictures needs no prompt.
 */
export function pictureModeOf(
  graph: ComfyGraph,
  bindings: TemplateBindings,
): { name: string; mode: ManifestMode } | undefined {
  const taken = takenPictures(bindings.pictures?.refs ?? [], bindings.images ?? {});
  const start = startOf(graph, bindings);
  if (taken.refs === undefined && taken.images === undefined && start.init === undefined) {
    return undefined;
  }
  const size = sizeOf(taken, start, { graph, bindings });
  const mode: ManifestMode = {
    ...taken,
    ...start,
    ...(size === undefined ? {} : { size }),
    ...boxesOf(graph, bindings),
    ...(stylesOnly(taken, start) ? { prompt: 'optional' as const } : {}),
  };
  const { name, label } = nameOf(modeInputs(mode));
  return { name, mode: { label, ...mode } };
}
