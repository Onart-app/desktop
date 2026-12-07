import {
  applyPictures,
  applyRecipes,
  areaSideOf,
  drawnSize,
  idsAbove,
  isUrlVariant,
  modeInputs,
  modeParts,
  placeTextEncoder,
  roleVariant,
  spliceKnob,
  spliceLoras,
  variantFileName,
} from '@onart/contracts';

import type { TemplateEntry } from '@onart/contracts';
import type {
  AreaPicture,
  ComfyGraph,
  ModeInputs,
  RecipeOptions,
  ResolvedJob,
  RunPlacement,
  TemplateBindings,
  TemplateSlot,
} from '@onart/contracts';

/** How a graph is built beside the job: where the text encoder runs, and the list the area passes' preview pictures are recorded in. */
export interface BuildHow {
  readonly placement?: RunPlacement | undefined;
  readonly pictures?: AreaPicture[] | undefined;
}

/** The graph and bindings a job builds from: the entry's own, or the graph of its mode. */
interface Parts {
  readonly manifest: TemplateEntry['manifest'];
  readonly graph: ComfyGraph;
  readonly bindings: TemplateBindings;
  /** Whether the mode's pictures are the recipes' (laid on a text-to-image graph) and not the graph's own. */
  readonly recipes: boolean;
}

/**
 * The separator of a sub-folder in ComfyUI's choice lists. The engine lists its files with `os.path.relpath`, so the separator is its
 * operating system's: a backslash on Windows, which is where the engine runs unless the caller says otherwise.
 */
export const WINDOWS_SEPARATOR = '\\';

/**
 * The value a loader input takes for a role: the file name of the variant the job names (the role's default when it names none),
 * under its sub-folder, joined by the engine's `separator`. A role folder is `<ComfyUI folder>[/<owner>__<repo>]`: the first segment is
 * the engine's own folder, the rest (the collision folder) is part of the name the choice list shows.
 */
export function loaderName(
  manifest: TemplateEntry['manifest'],
  role: string,
  files: ResolvedJob['files'],
  separator: string = WINDOWS_SEPARATOR,
): string {
  const variant = roleVariant(manifest, role, files?.[role]?.variant);
  const folder = manifest.sources?.[role]?.folder ?? '';
  const inner = folder.split('/').slice(1);
  // a file of his own is named as the engine's list gives it, a backslash between its sub-folders; a download is one name
  const name = isUrlVariant(variant)
    ? [variantFileName(variant)]
    : variantFileName(variant).split('\\');
  return [...inner, ...name].join(separator);
}

/** Writes one value into one bound input of the cloned graph. */
function put(graph: ComfyGraph, slot: TemplateSlot, value: string | number | boolean): void {
  const node = graph[slot.node];
  if (node === undefined) {
    throw new Error(`the entry's graph has no node ${slot.node}`);
  }
  node.inputs[slot.input] = value;
}

/** Writes the prompt, and the negative for a model whose manifest takes one, into every slot of their role. */
function putPrompts(graph: ComfyGraph, parts: Parts, job: ResolvedJob): void {
  const { manifest, bindings } = parts;
  const slots = (main: TemplateSlot, also: readonly TemplateSlot[] = []): TemplateSlot[] => [
    main,
    ...also,
  ];
  for (const slot of slots(bindings.positive, bindings.positiveAlso)) {
    put(graph, slot, job.promptResolved);
  }
  if (bindings.negative !== undefined && manifest.features.negative !== false) {
    for (const slot of slots(bindings.negative, bindings.negativeAlso)) {
      put(graph, slot, job.negative);
    }
  }
}

/**
 * Writes the seed and the sampling values into the inputs the entry binds; a value the entry does not bind (fixed steps, a graph with
 * no noise to seed) is not written.
 */
function putSampling(graph: ComfyGraph, parts: Parts, job: ResolvedJob): void {
  const { manifest, bindings } = parts;
  if (bindings.seed !== undefined) {
    put(graph, bindings.seed, job.seed);
  }
  const values: [TemplateSlot | undefined, string | number | undefined][] = [
    [bindings.steps, job.steps],
    [bindings.cfg, job.cfg],
    [bindings.sampler, job.sampler ?? manifest.defaults.sampler],
    [bindings.scheduler, job.scheduler ?? manifest.defaults.scheduler],
  ];
  for (const [slot, value] of values) {
    if (slot !== undefined && value !== undefined) {
      put(graph, slot, value);
    }
  }
}

/** What the recipes take of the entry: the mode's inputs, the node numbering, the working size and grid, and the prompt's slots (a detail area's own text goes there). */
function recipeOptions(
  graph: ComfyGraph,
  parts: Parts,
  job: ResolvedJob,
  inputs: ModeInputs,
): RecipeOptions {
  const { bindings, manifest } = parts;
  return {
    inputs,
    ids: idsAbove(graph),
    areaSide: areaSideOf(job, manifest.profiles),
    grid: manifest.limits?.multipleOf,
    texts: [bindings.positive, ...(bindings.positiveAlso ?? [])],
  };
}

/**
 * Detail and remove areas are made by the recipes: a graph with pictures of its own, or none to bind them to, has no place for them.
 * @throws {Error} when the job has either.
 */
function refuseAreas(parts: Parts, job: ResolvedJob): void {
  const kind =
    job.detail === undefined ? (job.remove === undefined ? undefined : 'remove') : 'detail';
  if (kind !== undefined) {
    throw new Error(`${parts.manifest.id} has no place for ${kind} areas in the mode ${job.mode}`);
  }
}

/**
 * Lays the mode's pictures and the placement on the graph: the recipes through the anchors the entry carries, or for a graph with
 * pictures of its own the pictures into their slots.
 */
function putMode(graph: ComfyGraph, parts: Parts, job: ResolvedJob, how: BuildHow): void {
  const { recipe } = parts.bindings;
  const inputs = modeInputs(parts.manifest.modes[job.mode] ?? {});
  if (how.placement !== undefined && recipe !== undefined) {
    placeTextEncoder(graph, recipe, how.placement.textEncoder);
  }
  if (!parts.recipes || recipe === undefined) {
    refuseAreas(parts, job);
  }
  if (!parts.recipes) {
    applyPictures(graph, parts.bindings, job, { inputs, ids: idsAbove(graph) });
  } else if (recipe === undefined) {
    if (inputs.init || inputs.refs.max > 0) {
      throw new Error(`${parts.manifest.id} has no place for the mode ${job.mode}`);
    }
  } else {
    const options = { ...recipeOptions(graph, parts, job, inputs), pictures: how.pictures };
    applyRecipes(graph, recipe, job, options);
  }
}

/**
 * Writes the model's own knobs a job moved off their defaults (`job.params`) where the entry binds them: into the literal inputs, or as
 * the node spliced into the positive link. A knob left at its default is not in `job.params`, so the entry's graph stays.
 * @throws {Error} For a knob the entry does not have (a stale job).
 */
function putKnobs(graph: ComfyGraph, parts: Parts, job: ResolvedJob): void {
  const { manifest, bindings } = parts;
  for (const [name, value] of Object.entries(job.params ?? {})) {
    const binding = bindings.knobs?.[name];
    if (binding === undefined) {
      if (manifest.modes[job.mode]?.knobs !== undefined && name in (manifest.knobs ?? {})) {
        continue; // a mode of its own graph without the node the knob sits on
      }
      throw new Error(`${manifest.id} has no knob ${name}`);
    }
    if ('slots' in binding) {
      for (const slot of binding.slots) {
        put(graph, slot, value);
      }
    } else {
      spliceKnob(graph, binding, value);
    }
  }
}

/**
 * The engine graph of one job: a clone of the graph the job's mode builds from (the entry's own, or the graph of a mode that joined it,
 * `modeParts`) with the job's prompt, negative (only for a
 * model whose manifest takes one), seed, steps, cfg, sampler, scheduler, size, batch 1, the knobs it moved and the variant file names written into
 * the bound inputs, and the `SaveImage` prefix carrying the job id. The job's LoRAs are chained after the diffusion loader's model
 * (`bindings.model`) and every reader of that model reads the chain's end; a LoRA with an encoder half is chained into the encoder's
 * clip (`bindings.clip`) as well. The mode's pictures follow: the recipes (`applyRecipes`: a start image, an area edit, references; the
 * mode's inputs say which) on a text-to-image graph, or on a graph with pictures of its own (`applyPictures`) the pictures into their
 * `LoadImage` slots, and the text encoder moves to the processor when `how.placement` says so. Pure; a text-to-image job with no LoRAs
 * gets the entry's own graph. With a `how.pictures` list the area passes also preview what they drew and fill the list.
 * @throws {Error} for a picture the graph has no place for, or a mode it cannot take.
 */
export function buildTemplateGraph(
  entry: TemplateEntry,
  job: ResolvedJob,
  separator: string = WINDOWS_SEPARATOR,
  how: BuildHow = {},
): ComfyGraph {
  const { manifest } = entry;
  const parts: Parts = { manifest, ...modeParts(entry, job.mode) };
  const { bindings } = parts;
  const graph: ComfyGraph = structuredClone(parts.graph);
  putPrompts(graph, parts, job);
  putSampling(graph, parts, job);
  const drawn = drawnSize(job);
  for (const size of bindings.size) {
    put(graph, { node: size.node, input: size.width }, drawn.width);
    put(graph, { node: size.node, input: size.height }, drawn.height);
    if (size.batch !== undefined) {
      put(graph, { node: size.node, input: size.batch }, 1);
    }
  }
  for (const [role, slot] of Object.entries(bindings.files)) {
    put(graph, slot, loaderName(manifest, role, job.files, separator));
  }
  putKnobs(graph, parts, job);
  put(graph, { node: bindings.output, input: 'filename_prefix' }, `onart/${job.jobId}`);
  if (job.loras.length > 0) {
    if (bindings.model === undefined) {
      throw new Error(`${manifest.id} has no model output to chain LoRAs after`);
    }
    spliceLoras(graph, bindings.model, job.loras, bindings.clip);
  }
  putMode(graph, parts, job, how);
  return graph;
}
