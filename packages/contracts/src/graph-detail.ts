import { AREA_CHANNELS, featherRadius, featherSigma } from './area-mask.ts';
import {
  MASK_GROW,
  add,
  keepPicture,
  nodeOf,
  pictureLink,
  reachableFrom,
  refFor,
  setStrengthOn,
  vaeLink,
} from './graph-recipe-kit.ts';
import { inputName } from './resolved-job.ts';

import type { ComfyGraph } from './adapter-object-info.ts';
import type { DetailBox, ResolvedDetail } from './area-mask.ts';
import type { ComfyLink, Run } from './graph-recipe-kit.ts';
import type { TemplateSlot } from './template-bindings.ts';

/** The long side a detail area is enlarged to when the model names none, and the grid its sides snap to when it names none. */
const DETAIL_SIDE = 1024;
const DETAIL_GRID = 16;

/** Where one area's chain of nodes starts: its numbers run 100 apart from here, clear of the edit's 3xx. */
const AREA_FIRST = 400;
const AREA_STRIDE = 100;
/** Where inside an area's numbers the copy of the sampler's path starts. */
export const COPY_AT = 20;

/** The sampler's path from the latent to the picture: the nodes a detail area's chain clones, and the decode that ends it. */
export interface SamplingPath {
  readonly nodes: readonly string[];
  readonly decode: ComfyLink;
}

type Value = ComfyGraph[string]['inputs'][string];

/** Whether an input value links to one of `ids`. */
const linksTo = (value: Value | undefined, ids: Set<string>): boolean =>
  Array.isArray(value) && ids.has((value as ComfyLink)[0]);

/** `from` and every node that reads one of them, directly or through others. */
function readersOf(graph: ComfyGraph, from: Iterable<string>): Set<string> {
  const after = new Set(from);
  for (let grew = true; grew;) {
    grew = false;
    for (const [id, node] of Object.entries(graph)) {
      if (!after.has(id) && Object.values(node.inputs).some((value) => linksTo(value, after))) {
        after.add(id);
        grew = true;
      }
    }
  }
  return after;
}

/**
 * What the graph does between the latent and the picture, read before any recipe changes it: the nodes that read the sampler's latent
 * (the sampler itself, the decode, whatever stands between) and feed the picture, plus the node a strength lands on when it stands
 * outside them (a scheduler). A detail area clones them, so each area samples its own crop at its own strength.
 * @throws {Error} when no node of the graph both depends on the latent and feeds the picture.
 */
export function samplingPath(run: Run): SamplingPath {
  const decode = pictureLink(run);
  const after = readersOf(run.graph, [run.anchors.latent.node]);
  const feeding = reachableFrom(run.graph, decode[0]);
  if (!after.has(decode[0])) {
    throw new Error(
      'the graph has no sampler between the latent and the picture to redraw areas with',
    );
  }
  const own = (id: string): boolean =>
    (feeding.has(id) && after.has(id)) || id === run.anchors.strength?.node;
  return { nodes: Object.keys(run.graph).filter(own), decode };
}

/**
 * Copies each node of `made` (original id to copy id) into the graph: a link to a node `links` names (`made` and whatever else was
 * copied) points at its copy, every other link is shared.
 */
function copyNodes(
  run: Run,
  made: ReadonlyMap<string, string>,
  links: ReadonlyMap<string, string>,
): void {
  const copyOf = (value: Value): Value => {
    const copy = Array.isArray(value) ? links.get((value as ComfyLink)[0]) : undefined;
    return copy === undefined ? value : ([copy, (value as ComfyLink)[1]] as const);
  };
  for (const [id, copyId] of made) {
    const node = nodeOf(run, { node: id });
    run.graph[copyId] = {
      class_type: node.class_type,
      inputs: Object.fromEntries(
        Object.entries(node.inputs).map(([key, value]) => [key, copyOf(value)]),
      ),
    };
  }
}

/**
 * A copy of the sampler's path (node numbers from `first`) that starts from `latent` and runs at `strength`: its links to the path's
 * own nodes point at the copies, and its links to the nodes of `conditioning` (an area's own copy of the prompt's encoders) at theirs;
 * every other link (the model, the VAE, the frame's conditioning) is shared. Returns the copy's picture.
 */
export function cloneSampling(
  run: Run,
  path: SamplingPath,
  at: {
    readonly first: number;
    readonly latent: ComfyLink;
    readonly strength: number;
    readonly conditioning: ReadonlyMap<string, string>;
  },
): ComfyLink {
  if (path.nodes.length > AREA_STRIDE - COPY_AT - 2) {
    throw new Error('the sampler path is too long to copy for a detail area');
  }
  const made = new Map(path.nodes.map((id, index) => [id, run.id(at.first + index)]));
  copyNodes(run, made, new Map([...at.conditioning, ...made]));
  const sampler = run.graph[made.get(run.anchors.latent.node) ?? ''];
  if (sampler === undefined) {
    throw new Error('the sampler is not on the path the detail areas clone');
  }
  sampler.inputs[run.anchors.latent.input] = at.latent;
  const { strength } = run.anchors;
  if (strength !== undefined) {
    const anchors = { strength: { ...strength, node: made.get(strength.node) ?? strength.node } };
    const steps = run.job.steps;
    setStrengthOn(
      { graph: run.graph, id: run.id, anchors, steps, splitAs: at.first + made.size },
      at.strength,
    );
  }
  return [made.get(path.decode[0]) ?? path.decode[0], path.decode[1]];
}

/** `value` rounded to a multiple of `grid`, at least `grid`. */
const onGrid = (value: number, grid: number): number =>
  Math.max(grid, Math.round(value / grid) * grid);

/** The size a box is enlarged to: its long side becomes `side`, the proportion kept, each side on the grid. */
const enlargedTo = (
  box: DetailBox,
  side: number,
  grid: number,
): { width: number; height: number } => {
  const scale = side / Math.max(box.width, box.height);
  return { width: onGrid(box.width * scale, grid), height: onGrid(box.height * scale, grid) };
};

/**
 * What one area's chain reads: the mask file's picture, the sampler's path, the picture to lay the area in and the slots that hold
 * the prompt's text (the positive one first), where an area's own text is written.
 */
interface DetailSource {
  readonly file: ComfyLink;
  readonly path: SamplingPath;
  readonly current: ComfyLink;
  readonly texts: readonly TemplateSlot[];
  /** The first picture slot of the encoder an area's own conditioning keeps: the slots before it hold the base of an area edit. */
  readonly from: number;
}

/**
 * An area's own conditioning: a copy of every node on the way from the prompt's text slots to the sampler's path (the encoders, the
 * guidance, whatever reads their output on the way), numbered after the sampler's copy. The text lands in the copy's own slots. An
 * encoder that takes pictures (the anchors' `refs`) keeps the pictures its slots hold from slot `from` on (the references, which a
 * detail area redraws with as the frame's own conditioning does) and none before it: the base an area edit puts in the first slot would
 * be drawn back instead of what the text says. Without `from` it keeps none (a remove pass has no picture of what it takes away).
 * Returns the copies by their originals' ids, for the sampler's copy to read.
 * @throws {Error} when the graph has no slot for the text, or the text's encoder does not feed the sampler.
 */
export function addAreaConditioning(
  run: Run,
  at: { readonly first: number; readonly prompt: string; readonly from?: number },
  source: Pick<DetailSource, 'path' | 'texts'>,
): ReadonlyMap<string, string> {
  const [positive] = source.texts;
  if (positive === undefined) {
    throw new Error('the graph has no place for the text of a detail area');
  }
  const { path } = source;
  const reading = readersOf(
    run.graph,
    source.texts.map((slot) => slot.node),
  );
  const feeding = new Set(path.nodes.flatMap((id) => [...reachableFrom(run.graph, id)]));
  const own = Object.keys(run.graph).filter(
    (id) => reading.has(id) && feeding.has(id) && !path.nodes.includes(id),
  );
  const start = at.first + COPY_AT + path.nodes.length + 1;
  if (!own.includes(positive.node) || start + own.length > at.first + AREA_STRIDE) {
    throw new Error('the prompt of the graph cannot be copied for a detail area');
  }
  const made = new Map(own.map((id, index) => [id, run.id(start + index)]));
  copyNodes(run, made, made);
  for (const slot of source.texts) {
    const copy = made.get(slot.node);
    if (copy !== undefined) {
      nodeOf(run, { node: copy }).inputs[slot.input] = at.prompt;
    }
  }
  const { refs } = run.anchors;
  const encoder = refs === undefined ? undefined : made.get(refs.node);
  if (refs !== undefined && encoder !== undefined) {
    const { inputs } = nodeOf(run, { node: encoder });
    for (const slot of refs.slots.slice(0, at.from ?? refs.slots.length)) {
      Reflect.deleteProperty(inputs, slot);
    }
  }
  return made;
}

/**
 * One area's own mask at the box's size (nodes `first + 4`, `13`…`18`): the green channel of the mask file cut at the area's own
 * bounds and laid on an empty mask of the box's size, so a neighbour's stroke inside the box stays out; then grown by `MASK_GROW`
 * and feathered by the area's size. A box stored without bounds is cut at the box itself. Returns the id of the feathered picture.
 */
function addAreaMask(run: Run, first: number, box: DetailBox, file: ComfyLink): string {
  const own = box.bounds ?? box;
  const stroke = add(run, first + 4, 'ImageCrop', {
    image: file,
    width: own.width,
    height: own.height,
    x: own.x,
    y: own.y,
  });
  const area = add(run, first + 13, 'ImageToMask', {
    image: refFor(stroke),
    channel: AREA_CHANNELS.detail,
  });
  let strokeMask = refFor(area);
  if (box.bounds !== undefined) {
    const empty = add(run, first + 17, 'SolidMask', {
      value: 0,
      width: box.width,
      height: box.height,
    });
    strokeMask = refFor(
      add(run, first + 18, 'MaskComposite', {
        destination: refFor(empty),
        source: strokeMask,
        x: box.bounds.x - box.x,
        y: box.bounds.y - box.y,
        operation: 'add',
      }),
    );
  }
  const grown = add(run, first + 14, 'GrowMask', {
    mask: strokeMask,
    expand: MASK_GROW,
    tapered_corners: true,
  });
  const picture = add(run, first + 15, 'MaskToImage', { mask: refFor(grown) });
  // a box stored without its own bounds is measured by the grown box
  const { width, height } = box.bounds ?? box;
  const radius = featherRadius(Math.min(width, height));
  const feathered = add(run, first + 16, 'ImageBlur', {
    image: refFor(picture),
    blur_radius: radius,
    sigma: featherSigma(radius),
  });
  return feathered;
}

/**
 * The detail area at `box` (nodes `first` to `first + 99`): cut from `current` with its margin, enlarged to the working size, encoded,
 * noised by its own mask (`addAreaMask`, scaled with the crop), redrawn by a copy of the sampler at the detail strength, scaled back,
 * matched to the colours it came from (`ColorTransfer`) and laid over `current` through the same mask at the frame's scale. An area
 * with a `prompt` is redrawn from its own copy of the conditioning (`addAreaConditioning`); one without shares the frame's. Returns
 * the picture with the area laid in.
 */
function addDetailArea(
  run: Run,
  at: {
    readonly first: number;
    readonly area: number;
    readonly box: DetailBox;
    readonly strength: number;
  },
  source: DetailSource,
): ComfyLink {
  const { first, box, area } = at;
  const size = enlargedTo(box, run.areaSide ?? DETAIL_SIDE, run.grid ?? DETAIL_GRID);
  const cut = { width: box.width, height: box.height, x: box.x, y: box.y };
  const crop = add(run, first, 'ImageCrop', { image: source.current, ...cut });
  const colours = add(run, first + 1, 'SplitImageWithAlpha', { image: refFor(crop) });
  const enlarged = add(run, first + 2, 'ImageScale', {
    image: [colours, 0],
    upscale_method: 'lanczos',
    ...size,
    crop: 'disabled',
  });
  keepPicture(run, refFor(enlarged), { pass: 'detail', area, role: 'crop' });
  const encoded = add(run, first + 3, 'VAEEncode', { pixels: refFor(enlarged), vae: vaeLink(run) });
  const part = addAreaMask(run, first, box, source.file);
  const laid = add(run, first + 5, 'ImageToMask', { image: refFor(part), channel: 'red' });
  const partScaled = add(run, first + 6, 'ImageScale', {
    image: refFor(part),
    upscale_method: 'bilinear',
    ...size,
    crop: 'disabled',
  });
  const noise = add(run, first + 7, 'ImageToMask', { image: refFor(partScaled), channel: 'red' });
  const noised = add(run, first + 8, 'SetLatentNoiseMask', {
    samples: refFor(encoded),
    mask: refFor(noise),
  });
  const conditioning =
    box.prompt === undefined
      ? new Map<string, string>()
      : addAreaConditioning(run, { first, prompt: box.prompt, from: source.from }, source);
  const drawn = cloneSampling(run, source.path, {
    first: first + COPY_AT,
    latent: refFor(noised),
    strength: at.strength,
    conditioning,
  });
  keepPicture(run, drawn, { pass: 'detail', area, role: 'redraw' });
  const drawnColours = add(run, first + 9, 'SplitImageWithAlpha', { image: drawn });
  const back = add(run, first + 10, 'ImageScale', {
    image: [drawnColours, 0],
    upscale_method: 'lanczos',
    width: box.width,
    height: box.height,
    crop: 'disabled',
  });
  const matched = add(run, first + 11, 'ColorTransfer', {
    image_target: refFor(back),
    image_ref: [colours, 0],
    method: 'reinhard_lab',
    source_stats: 'per_frame',
    strength: 1,
  });
  const pasted = add(run, first + 12, 'ImageCompositeMasked', {
    destination: source.current,
    source: refFor(matched),
    x: box.x,
    y: box.y,
    resize_source: false,
    mask: refFor(laid),
  });
  return refFor(pasted);
}

/**
 * The detail pass (node 320 loads the mask file, then 100 numbers an area from 400): each area of `detail.boxes` in turn,
 * on the result of the one before. It works on the edit's result when the mode repaints a masked area and the job has an edit or remove
 * pass, else on the start image alone (its alpha laid back as the area edit does), and it is the picture the output reads. `texts` are the template's prompt slots (the
 * positive's first, then the other inputs that carry the same text): a box with a `prompt` writes it into its own copy of them. The
 * encoder's picture slots are filled before it runs, and `from` is the first of them a copy keeps (see `addAreaConditioning`); both
 * are `prompts`.
 */
export function addDetail(
  run: Run,
  detail: ResolvedDetail,
  path: SamplingPath,
  prompts: { readonly texts?: readonly TemplateSlot[] | undefined; readonly from?: number } = {},
): void {
  const { texts = [], from = 0 } = prompts;
  const { init, mask } = run.job;
  if (init === undefined || mask === undefined) {
    throw new Error('detail areas need an init image and a mask');
  }
  const file = refFor(add(run, 320, 'LoadImage', { image: inputName(mask) }));
  let current: ComfyLink;
  if (run.inputs.mask && detail.alone !== true) {
    current = pictureLink(run);
  } else {
    const base = add(run, 301, 'LoadImage', { image: inputName(init) });
    const joined = add(run, 311, 'JoinImageWithAlpha', { image: refFor(base), alpha: [base, 1] });
    current = refFor(joined);
  }
  detail.boxes.forEach((box, index) => {
    current = addDetailArea(
      run,
      {
        first: AREA_FIRST + index * AREA_STRIDE,
        area: index + 1,
        box,
        strength: box.strength ?? detail.strength,
      },
      { file, path, current, texts, from },
    );
  });
  nodeOf(run, run.anchors.picture).inputs[run.anchors.picture.input] = current;
}
