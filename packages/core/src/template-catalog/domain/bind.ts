/**
 * Binding: finds, in a converted graph, the inputs a job writes into — prompt, negative, seed, steps, cfg,
 * sampler, scheduler, size, the model files — and reads the template's own values as the entry's proposed defaults. Pure and
 * refused by default: a graph the rules do not cover is not bound, and the answer says why.

 * - The graph is cut to what the one live output reaches (of several, the one the last decode feeds); exactly one sampler
 *   (`KSampler`, `SamplerCustom`, `SamplerCustomAdvanced`) fed by a latent source may be on that path (`bind-sampler.ts`).
 * - The text trace from the sampler to its encoders is `bind-text.ts`; the positive and the negative bindings must be different
 *   inputs.
 * - `DualCFGGuider` (OmniGen2): `cfg` binds `cfg_conds`; `cfg_cond2_negative` keeps the template's fixed value.
 * - Every bound input must hold a plain value, never a link (a switch, a primitive or a string node would make the stored value stale).
 * - The pictures a template takes (`bind-pictures.ts`) are bound alongside: each `LoadImage` of the output's cone is read by where its
 *   outputs go.
 * - The graph recipes' anchors (`bind-recipe.ts`) are found alongside: they bind no value, so a graph without them is bound all the same.
 */
import { BUILT_IN_FILES } from '@onart/contracts';
import { LOADERS, roleOfFolder } from './allow.ts';
import { recipeAnchors } from './bind-recipe.ts';
import { sampling } from './bind-sampler.ts';
import { picturesOf } from './bind-pictures.ts';
import { textBindings } from './bind-text.ts';
import { cutGraph, inputSpecOf, isLink, reader, Refused, stop } from './bind-read.ts';

import type { ComfyGraph, ModelOutput, TemplateBindings, TemplateSlot } from '@onart/contracts';
import type { Converted } from './convert.ts';
import type { At, BindRefusal, NodeSpecs, Reader } from './bind-read.ts';
import type { Sampling } from './bind-sampler.ts';
import type { ModelRef } from './ui.ts';

/** A model file a loader of the bound graph names, with the URL the template gives for it. */
export interface BoundFile {
  readonly role: string;
  readonly node: string;
  readonly input: string;
  readonly name: string;
  readonly url: string;
  readonly directory: string;
}

/** The template's own values: what the entry proposes as its defaults. */
export interface Proposal {
  /** The template's step count: the schedule's input, else the count the template fixes. */
  readonly steps: number;
  readonly cfg: number | undefined;
  /** Absent when the sampler is a node that holds no name. */
  readonly sampler: string | undefined;
  readonly scheduler: string | undefined;
  readonly width: number;
  readonly height: number;
  /** The grid the latent node's size inputs step by (at least 16, the grid the studio draws on when the node is not known). */
  readonly grid: number;
  /** The text in the negative encoder, when the negative is bound. */
  readonly negative: string | undefined;
}

/** A bound graph: the graph cut to the output's path, the bindings, the proposal and the model files. */
export interface Bound {
  readonly graph: ComfyGraph;
  readonly bindings: TemplateBindings;
  readonly proposal: Proposal;
  readonly files: readonly BoundFile[];
}

/** The binder's answer. */
export type BindResult =
  | { readonly ok: true; readonly value: Bound }
  | { readonly ok: false; readonly refusals: readonly BindRefusal[] };

/**
 * The latent's size entry and any node that carries a width and a height of its own (`ModelSampling*`, a schedule such as
 * `Flux2Scheduler`). A size may be read from a picture (`GetImageSize`); a sampler that starts on a picture's own latent has no size entry.
 */
function sizeBindings(read: Reader, graph: ComfyGraph, sample: Sampling): TemplateBindings['size'] {
  const { latent } = sample;
  const sizes: TemplateBindings['size'] = [];
  if (latent !== undefined) {
    const batch =
      'batch_size' in latent.node.inputs ? read.slot(latent, 'batch_size').input : undefined;
    read.sizeSlot(latent, 'width');
    read.sizeSlot(latent, 'height');
    sizes.push({
      node: latent.id,
      width: 'width',
      height: 'height',
      ...(batch === undefined ? {} : { batch }),
    });
  }
  for (const [id, node] of Object.entries(graph)) {
    if (
      (node.class_type.startsWith('ModelSampling') || id === sample.schedule?.id) &&
      'width' in node.inputs &&
      'height' in node.inputs
    ) {
      read.sizeSlot({ id, node }, 'width');
      read.sizeSlot({ id, node }, 'height');
      sizes.push({ node: id, width: 'width', height: 'height' });
    }
  }
  return sizes;
}

/** The model a loader's file input names in the node's `properties.models`, which must sit in the folder the loader reads. */
function modelOf(
  models: Converted['models'],
  at: At,
  loader: { input: string; folder: string },
  name: string,
): ModelRef {
  const where = { id: at.id, cls: at.node.class_type };
  const ref = models[at.id]?.find((one) => one.name === name);
  if (ref === undefined) {
    return stop('file-without-url', `${name} has no entry in the node's properties.models`, where);
  }
  if (ref.directory !== loader.folder) {
    return stop(
      'folder-mismatch',
      `${name} is listed under ${ref.directory}, the loader reads ${loader.folder}`,
      where,
    );
  }
  return ref;
}

/** The role of a loader's file: its own, or the next numbered one (`checkpoint2`) when an earlier loader took it (a base and a refiner). */
function roleFor(taken: Readonly<Record<string, TemplateSlot>>, role: string): string {
  let name = role;
  for (let number = 2; name in taken; number += 1) {
    name = `${role}${String(number)}`;
  }
  return name;
}

/**
 * The inputs of a node outside {@link LOADERS} that hold a plain name the node's `properties.models` lists (a LoRA loader, any
 * loader the engine has), each with the template's reference for the file.
 */
function namedFiles(at: At, models: Converted['models']): { input: string; ref: ModelRef }[] {
  return Object.entries(at.node.inputs).flatMap(([input, value]) => {
    const ref =
      typeof value === 'string' ? models[at.id]?.find((one) => one.name === value) : undefined;
    return ref === undefined ? [] : [{ input, ref }];
  });
}

/**
 * The file slots of every node on the path that names a file, one per role, with the URL the template names for the file. The
 * loaders of {@link LOADERS} keep their roles and refuse a file with no URL; any other node binds what its own models list names,
 * in the role of the folder the template gives (`lora`, `lora2`).
 */
function fileBindings(
  read: Reader,
  graph: ComfyGraph,
  models: Converted['models'],
): { slots: TemplateBindings['files']; files: BoundFile[] } {
  const slots: Record<string, TemplateSlot> = {};
  const files: BoundFile[] = [];
  const add = (file: BoundFile): void => {
    const role = roleFor(slots, file.role);
    slots[role] = { node: file.node, input: file.input };
    files.push({ ...file, role });
  };
  for (const [id, node] of Object.entries(graph)) {
    const at = { id, node };
    const loaders = LOADERS[node.class_type];
    for (const { input, ref } of loaders === undefined ? namedFiles(at, models) : []) {
      const role = roleOfFolder(ref.directory);
      add({ role, node: id, input, name: ref.name, url: ref.url, directory: ref.directory });
    }
    for (const loader of loaders ?? []) {
      const name = String(read.value(at, loader.input));
      if (BUILT_IN_FILES[node.class_type]?.includes(name) !== true) {
        const { url } = modelOf(models, at, loader, name);
        add({
          role: loader.role,
          node: id,
          input: loader.input,
          name,
          url,
          directory: loader.folder,
        });
      }
    }
  }
  return { slots, files };
}

/** The loader classes of the diffusion model itself: a checkpoint or a bare diffusion model, not an encoder or a VAE. */
const MODEL_LOADERS: readonly string[] = Object.entries(LOADERS)
  .filter(([, slots]) =>
    slots.some((slot) => slot.role === 'diffusion' || slot.role === 'checkpoint'),
  )
  .map(([cls]) => cls);

/** The output of the loader `start`'s `input` comes from, walking back along `input` through the nodes that patch it; `undefined` when it does not end at one of `loaders`. */
function loaderOutput(
  graph: ComfyGraph,
  start: At,
  input: 'model' | 'clip',
  loaders: readonly string[],
): ModelOutput | undefined {
  let link = start.node.inputs[input];
  for (let hops = 0; isLink(link) && hops <= Object.keys(graph).length; hops += 1) {
    const [id, output] = link;
    const node = graph[id];
    if (node === undefined) {
      return undefined;
    }
    if (loaders.includes(node.class_type)) {
      return { node: id, output };
    }
    link = node.inputs[input];
  }
  return undefined;
}

/**
 * The MODEL output of the loader the first sampler's model comes from, walking back through the nodes that patch it (`ModelSampling*`,
 * a LoRA, `CFGNorm`); `undefined` when it does not end at a diffusion loader, and the entry then takes no LoRAs.
 */
const modelOutput = (graph: ComfyGraph, sample: Sampling): ModelOutput | undefined =>
  loaderOutput(graph, sample.text.at, 'model', MODEL_LOADERS);

/** The loader classes that give a CLIP: a checkpoint or a text-encoder loader. */
const CLIP_LOADERS: readonly string[] = Object.entries(LOADERS)
  .filter(([, slots]) =>
    slots.some((slot) => slot.role === 'checkpoint' || slot.role.startsWith('textEncoder')),
  )
  .map(([cls]) => cls);

/**
 * The CLIP output of the loader the positive encoder reads its `clip` from, walking back through the nodes that patch it
 * (`CLIPSetLastLayer`, a LoRA); `undefined` when it does not end at a loader, and a LoRA's encoder half is then dropped with a warning.
 */
const clipOutput = (graph: ComfyGraph, encoder: At): ModelOutput | undefined =>
  loaderOutput(graph, encoder, 'clip', CLIP_LOADERS);

const numberOf = (value: string | number | boolean): number => Number(value);

/** The grid the studio draws on when the latent node does not tell: the finest the models it ships were reviewed at. */
const DEFAULT_GRID = 16;

/** The side a template draws at when no node holds a size of its own (a latent made from a picture): the studio's usual native side. */
const NATIVE_SIDE = 1024;

/** The grid of a latent node: the step of its size inputs, never finer than {@link DEFAULT_GRID}. */
function gridOf(specs: NodeSpecs | undefined, latent: At | undefined): number {
  const steps = ['width', 'height'].map((input) => {
    const step =
      latent === undefined
        ? undefined
        : inputSpecOf(specs, latent.node.class_type, input)?.[1]?.step;
    return typeof step === 'number' ? step : 0;
  });
  return Math.max(DEFAULT_GRID, ...steps);
}

type Plain = string | number | boolean;

/** The template's own values at the bound inputs: the proposed defaults. */
function proposalOf(
  graph: ComfyGraph,
  sample: Sampling,
  size: TemplateBindings['size'],
  extra: { negative: string | undefined; grid: number },
): Proposal {
  const valueOf = (slot: TemplateSlot): Plain => graph[slot.node]?.inputs[slot.input] as Plain;
  const latent = size[0];
  const at = (input: string | undefined): Plain => {
    const value = valueOf({ node: latent?.node ?? '', input: input ?? '' });
    return typeof value === 'number' ? value : NATIVE_SIDE;
  };
  return {
    steps: sample.steps === undefined ? sample.fixedSteps : numberOf(valueOf(sample.steps)),
    cfg: sample.cfg === undefined ? undefined : numberOf(valueOf(sample.cfg)),
    sampler: sample.sampler === undefined ? undefined : String(valueOf(sample.sampler)),
    scheduler: sample.scheduler === undefined ? undefined : String(valueOf(sample.scheduler)),
    width: numberOf(at(latent?.width)),
    height: numberOf(at(latent?.height)),
    grid: extra.grid,
    negative: extra.negative,
  };
}

/** The values that are there: a binding the graph has none of is left out of the bindings, never written as `undefined`. */
const present = <T extends object>(values: T): Partial<T> =>
  Object.fromEntries(Object.entries(values).filter(([, one]) => one !== undefined)) as Partial<T>;

/** The bindings from the parts the binder found. */
function bindingsOf(
  output: string,
  sample: Sampling,
  text: ReturnType<typeof textBindings>,
  rest: Pick<TemplateBindings, 'size' | 'files' | 'model' | 'clip' | 'pictures' | 'images'>,
): TemplateBindings {
  return {
    output,
    positive: text.positive,
    ...present({
      negative: text.negative,
      positiveAlso: text.positiveAlso.length === 0 ? undefined : text.positiveAlso,
      negativeAlso: text.negativeAlso.length === 0 ? undefined : text.negativeAlso,
      seed: sample.seed,
      steps: sample.steps,
      cfg: sample.cfg,
      sampler: sample.sampler,
      scheduler: sample.scheduler,
    }),
    size: rest.size,
    files: rest.files,
    ...present({
      model: rest.model,
      clip: rest.model === undefined ? undefined : rest.clip,
      pictures: rest.pictures,
      images: rest.images,
    }),
  };
}

/**
 * Binds a converted graph, or says why not. With the engine's node list (`specs`) the binder reads what a node is from its inputs and
 * outputs (an encoder, a latent source); without it, only from the classes it knows by name.
 */
export function bindGraph(converted: Converted, specs?: NodeSpecs): BindResult {
  try {
    const { graph, output } = cutGraph(converted.graph);
    const read = reader(graph, converted.typed, specs);
    const sample = sampling(read, graph);
    const text = textBindings(read, sample);
    const size = sizeBindings(read, graph, sample);
    const { slots, files } = fileBindings(read, graph, converted.models);
    const pictures = picturesOf(read, graph, sample, size);
    const plain = bindingsOf(output, sample, text, {
      size,
      files: slots,
      model: modelOutput(graph, sample),
      clip: clipOutput(graph, text.encoder),
      ...pictures,
    });
    const recipe = recipeAnchors(read, graph, sample, plain);
    const bindings = recipe === undefined ? plain : { ...plain, recipe };
    return {
      ok: true,
      value: {
        graph,
        bindings,
        files,
        proposal: proposalOf(graph, sample, size, {
          negative: text.negativeText,
          grid: gridOf(specs, sample.latent),
        }),
      },
    };
  } catch (error) {
    if (error instanceof Refused) {
      return { ok: false, refusals: [error.refusal] };
    }
    throw error;
  }
}
