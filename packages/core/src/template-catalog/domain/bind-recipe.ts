/**
 * The anchors of the graph recipes: the places in a bound graph where a start image, an area edit and references
 * attach. Found from the graph, its bindings and the engine's node list alone, so a refresh reads them again from every stored
 * version; a graph that lacks the sampler's latent, the decode's VAE or the output's picture has none, and offers text to image only.
 * A name stays out of it: a node is what its inputs and outputs say it is, so without the node list there are no anchors.
 */
import { comboChoices } from '@onart/contracts';

import { Refused, inputSpecOf, inputsOf, isLink, reader } from './bind-read.ts';
import { sampling } from './bind-sampler.ts';

import type { ComfyGraph, RecipeAnchors, TemplateBindings, TemplateSlot } from '@onart/contracts';
import type { At, InputSpecOf, NodeSpecs, Reader } from './bind-read.ts';
import type { Sampling } from './bind-sampler.ts';

type Strength = NonNullable<RecipeAnchors['strength']>;

/** The VAE the output's decode reads, and the output's picture input; both or neither. */
function pictureOf(
  graph: ComfyGraph,
  output: string,
): { vae: RecipeAnchors['vae']; picture: TemplateSlot } | undefined {
  const images = graph[output]?.inputs.images;
  const decode = isLink(images) ? graph[images[0]] : undefined;
  const vae = decode?.inputs.vae;
  return decode?.class_type.startsWith('VAEDecode') === true && isLink(vae)
    ? { vae: { node: vae[0], output: vae[1] }, picture: { node: output, input: 'images' } }
    : undefined;
}

/** A literal strength: a number input of 0..1 (`denoise`). */
const isStrength = (value: unknown): value is number =>
  typeof value === 'number' && value >= 0 && value <= 1;

/**
 * How a strength reaches the sampler path: a literal `denoise` on the sampler or on the scheduler it reads its sigmas from; the first
 * step of a `KSamplerAdvanced` (it needs the step count to write); else a SIGMAS link to split.
 */
function strengthOf(
  graph: ComfyGraph,
  sample: Sampling,
  bindings: TemplateBindings,
): Strength | undefined {
  const { id, node } = sample.samplerAt;
  if (isStrength(node.inputs.denoise)) {
    return { by: 'denoise', node: id, input: 'denoise' };
  }
  if (typeof node.inputs.start_at_step === 'number' && bindings.steps !== undefined) {
    return { by: 'startAt', node: id, input: 'start_at_step' };
  }
  const sigmas = node.inputs.sigmas;
  if (!isLink(sigmas)) {
    return undefined;
  }
  return isStrength(graph[sigmas[0]]?.inputs.denoise)
    ? { by: 'denoise', node: sigmas[0], input: 'denoise' }
    : { by: 'sigmas', node: id, input: 'sigmas' };
}

/** What an auto-growing input's template says: the picture inputs it grows, their names and the least it holds. */
interface GrowTemplate {
  readonly input?: { readonly required?: Record<string, readonly [unknown]> };
  readonly names?: readonly string[];
  readonly min?: number;
}

/**
 * The picture slots one input gives: the names of an auto-growing group of pictures (`images.image_1`), the input itself when it is
 * a picture, none otherwise. `undefined` when a picture is required, so a text-only run has no way to fill the node.
 */
function slotsOfInput(
  name: string,
  [type, options]: InputSpecOf,
  required: boolean,
): string[] | undefined {
  if (type === 'IMAGE') {
    return required ? undefined : [name];
  }
  const template = (options?.template ?? {}) as GrowTemplate;
  const grows = Object.values(template.input?.required ?? {}).every(([one]) => one === 'IMAGE');
  if (type !== 'COMFY_AUTOGROW_V3' || !grows || template.names === undefined) {
    return [];
  }
  return (template.min ?? 0) === 0 ? template.names.map((slot) => `${name}.${slot}`) : undefined;
}

/** The picture slots of an encoder's inputs, in the order references fill them; none when a picture is required. */
function slotsOf(
  inputs: readonly [string, InputSpecOf][],
  required: ReadonlySet<string>,
): string[] {
  const slots: string[] = [];
  for (const [name, spec] of inputs) {
    const found = slotsOfInput(name, spec, required.has(name));
    if (found === undefined) {
      return [];
    }
    slots.push(...found);
  }
  return slots;
}

/** The `resolution` input a node sizes its pictures to, with the step of its values; absent when the graph holds no literal for it. */
function resolutionOf(read: Reader, at: At): { input: string; step: number } | undefined {
  const step = inputSpecOf(read.specs, at.node.class_type, 'resolution')?.[1]?.step;
  return typeof at.node.inputs.resolution === 'number' &&
    typeof step === 'number' &&
    Number.isInteger(step) &&
    step > 0
    ? { input: 'resolution', step }
    : undefined;
}

/**
 * The picture slots of the node the prompt is written into, when it is a text encoder that takes pictures: a CONDITIONING output, a
 * list of optional picture inputs (an auto-growing group of them, or plain IMAGE inputs), its `vae` input, a `resolution` with its
 * step that the node sizes the pictures to, and the index of its LATENT output.
 */
function refsOf(read: Reader, positive: At): RecipeAnchors['refs'] {
  const spec = read.specs?.[positive.node.class_type];
  if (!spec?.output.includes('CONDITIONING')) {
    return undefined;
  }
  const inputs = inputsOf(read.specs, positive.node.class_type);
  const slots = slotsOf(inputs, new Set(Object.keys(spec.input.required ?? {})));
  if (slots.length === 0) {
    return undefined;
  }
  const vae = inputs.find(([, [type]]) => type === 'VAE')?.[0];
  const resolution = resolutionOf(read, positive);
  const latent = spec.output.indexOf('LATENT');
  return {
    node: positive.id,
    slots,
    ...(vae === undefined ? {} : { vae }),
    ...(resolution === undefined ? {} : { resolution }),
    ...(latent < 0 ? {} : { latent }),
  };
}

/** The `device` input of the text encoder's loader, when the node list says it can be `cpu`. */
function deviceOf(
  read: Reader,
  graph: ComfyGraph,
  bindings: TemplateBindings,
): TemplateSlot | undefined {
  const slot = bindings.files.textEncoder;
  const cls = slot === undefined ? undefined : graph[slot.node]?.class_type;
  const spec = cls === undefined ? undefined : inputSpecOf(read.specs, cls, 'device');
  return slot !== undefined && spec !== undefined && comboChoices(spec)?.includes('cpu') === true
    ? { node: slot.node, input: 'device' }
    : undefined;
}

/**
 * The anchors from the parts the binder already found; `undefined` when there is no node list or the graph has no place for a start
 * image (no decode of the output's picture). `sample` is the binder's reading of the sampler path.
 */
export function recipeAnchors(
  read: Reader,
  graph: ComfyGraph,
  sample: Sampling,
  bindings: TemplateBindings,
): RecipeAnchors | undefined {
  const picture = pictureOf(graph, bindings.output);
  if (
    read.specs === undefined ||
    picture === undefined ||
    !isLink(sample.samplerAt.node.inputs.latent_image)
  ) {
    return undefined;
  }
  const strength = strengthOf(graph, sample, bindings);
  const positive = read.peek(bindings.positive.node);
  const refs = positive === undefined ? undefined : refsOf(read, positive);
  const device = deviceOf(read, graph, bindings);
  return {
    latent: { node: sample.samplerAt.id, input: 'latent_image' },
    ...picture,
    ...(strength === undefined ? {} : { strength }),
    ...(refs === undefined ? {} : { refs }),
    ...(device === undefined ? {} : { device }),
  };
}

/**
 * The anchors of a stored entry's graph, read again from the graph, its bindings and the node list: pure, so a refresh runs it over
 * every stored version without moving its graph, hash, version or files. `undefined` for a graph the binder's rules do not cover.
 */
export function anchorsOf(
  graph: ComfyGraph,
  bindings: TemplateBindings,
  specs: NodeSpecs,
): RecipeAnchors | undefined {
  try {
    const read = reader(graph, {}, specs);
    return recipeAnchors(read, graph, sampling(read, graph), bindings);
  } catch (error) {
    if (error instanceof Refused) {
      return undefined;
    }
    throw error;
  }
}
