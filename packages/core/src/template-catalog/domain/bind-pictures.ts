/**
 * The pictures a template takes: each `LoadImage` of the output's cone is read by where its outputs go, by the node
 * list's types and never by a class name's meaning:

 * - a picture slot of an encoder, or its latent into `ReferenceLatent`: a reference (`pictures.refs`);
 * - the latent the sampler starts on, made from the picture (`VAEEncode`): the start picture (`pictures.init`), and the `pixels`
 *   input that makes it is the one a job scales to the size it draws (`pictures.fit`);
 * - an input that takes a MASK, beside a start picture: the inputs the studio's soft mask replaces (`pictures.mask`);
 * - a node that also takes a control net or a model patch, through any preprocessor: the named input `control`;
 * - `CLIPVisionEncode`: the named input `style`;
 * - anything else: the named input `image`, offered with no meaning given.

 * A picture whose every way to the output runs through an optional input (a slot of an encoder, `ReferenceLatent`'s latent) can be
 * left out: those inputs are listed as `drop`, so a job with fewer pictures cuts them.
 */
import { compareNodeIds } from '@onart/contracts';

import { OUTPUTS, SAMPLERS } from './allow.ts';
import { inputSpecOf, inputsOf, isLink, stop } from './bind-read.ts';
import { MATCHED } from './widgets.ts';

import type {
  ComfyGraph,
  PictureSlot,
  Pictures,
  TemplateBindings,
  TemplateSlot,
} from '@onart/contracts';
import type { NodeSpecs, Reader } from './bind-read.ts';
import type { Sampling } from './bind-sampler.ts';

/** What a picture's way ends in. */
type Kind = 'ref' | 'init' | 'mask' | 'control' | 'style' | 'size' | 'other';

/** One end of a picture's way: the input it reaches and what that input is. */
interface Sink {
  readonly kind: Kind;
  readonly node: string;
  readonly input: string;
}

/** The inputs of other nodes that read a node's outputs. */
interface Consumer {
  readonly node: string;
  readonly input: string;
  readonly output: number;
}

const consumersOf = (graph: ComfyGraph, id: string): Consumer[] =>
  Object.entries(graph).flatMap(([node, one]) =>
    Object.entries(one.inputs).flatMap(([input, value]) =>
      isLink(value) && value[0] === id ? [{ node, input, output: value[1] }] : [],
    ),
  );

const AUTOGROW = 'COMFY_AUTOGROW_V3';

/** What the node list says of a group input's template: the type of an auto-growing slot, the types a matched input allows. */
interface GroupTemplate {
  readonly input?: { readonly required?: Record<string, readonly [unknown]> };
  readonly allowed_types?: string;
  readonly min?: number;
}

const templateOf = (
  spec: readonly [unknown, Record<string, unknown>?] | undefined,
): GroupTemplate | undefined => (spec?.[1] as { template?: GroupTemplate } | undefined)?.template;

/** The type of the slots an auto-growing group grows. */
function slotType(template: GroupTemplate | undefined): string {
  const slot = Object.values(template?.input?.required ?? {})[0]?.[0];
  return typeof slot === 'string' ? slot : '';
}

/** The type an input takes, by the node list: an auto-growing group's slot takes its group's, a matched input its allowed types. */
function inputType(specs: NodeSpecs, cls: string, input: string): string {
  const spec = inputSpecOf(specs, cls, input.split('.')[0] ?? input);
  const type = spec?.[0];
  if (type === AUTOGROW) {
    return slotType(templateOf(spec));
  }
  return type === MATCHED ? (templateOf(spec)?.allowed_types ?? '') : String(type);
}

/** Whether a node only turns pictures and masks into pictures and masks (a scale, a preprocessor, a mask operation). */
const isTransform = (outputs: readonly string[]): boolean =>
  outputs.length > 0 &&
  outputs.every((type) =>
    type.split(',').every((one) => one === 'IMAGE' || one === 'MASK' || one === MATCHED),
  );

/** Whether an input may be left unlinked: in the class's optional inputs, or a slot of an auto-growing group that has no minimum. */
function isOptionalInput(specs: NodeSpecs, cls: string, input: string): boolean {
  const spec = specs[cls]?.input;
  const grown = spec?.required?.[input.split('.')[0] ?? input];
  return (
    spec?.optional?.[input] !== undefined ||
    (grown?.[0] === AUTOGROW && (templateOf(grown)?.min ?? 0) === 0)
  );
}

/** The binder's view of one graph: what the walks below read. */
interface Walker {
  readonly graph: ComfyGraph;
  readonly specs: NodeSpecs;
  /** The size inputs a job writes a literal into (`node.input`): a picture's size read into one of them is not a way the picture needs. */
  readonly sizes: ReadonlySet<string>;
}

/** Whether a node only reads a size from a picture and every place it gives it to is a size input the job writes. */
function readsSizeOnly(at: Walker, id: string): boolean {
  const outputs = at.specs[at.graph[id]?.class_type ?? '']?.output ?? [];
  return (
    outputs.length > 0 &&
    outputs.every((type) => type === 'INT') &&
    consumersOf(at.graph, id).every(({ node, input }) => at.sizes.has(`${node}.${input}`))
  );
}

/** Where a latent made from a picture goes next: the sampler's start, a reference latent, or on through a node that gives a latent. */
function latentSink(at: Walker, one: Consumer, seen: Set<string>): Sink[] {
  const cls = at.graph[one.node]?.class_type ?? '';
  const sink = (kind: Kind): Sink[] => [{ kind, node: one.node, input: one.input }];
  if ((SAMPLERS as readonly string[]).includes(cls) && one.input === 'latent_image') {
    return sink('init');
  }
  if (cls === 'ReferenceLatent') {
    return sink('ref');
  }
  // a noise mask, a batch: the latent goes on
  return (at.specs[cls]?.output ?? []).includes('LATENT')
    ? latentSinks(at, one.node, seen)
    : sink('other');
}

/** The ends of the way a latent takes from a node that made it from a picture. */
function latentSinks(at: Walker, id: string, seen: Set<string>): Sink[] {
  const made = at.specs[at.graph[id]?.class_type ?? '']?.output ?? [];
  return consumersOf(at.graph, id).flatMap((one) => {
    const key = `${one.node}.${one.input}`;
    if (made[one.output] !== 'LATENT' || seen.has(key)) {
      return [];
    }
    seen.add(key);
    return latentSink(at, one, seen);
  });
}

/** What a consumer of a picture takes and gives, as the rules below read it. */
interface Use {
  readonly takes: (...types: string[]) => boolean;
  readonly type: string;
  readonly outputs: readonly string[];
}

/** The kind a node's own inputs and outputs make of the picture it takes, in the order of precedence. */
const USES: readonly (readonly [(use: Use) => boolean, Kind])[] = [
  [({ takes }) => takes('CONTROL_NET', 'MODEL_PATCH'), 'control'],
  [({ takes, type }) => takes('CLIP_VISION') && type === 'IMAGE', 'style'],
  [({ outputs, type }) => outputs.includes('CONDITIONING') && type === 'IMAGE', 'ref'],
];

/** Whether a node makes a latent from the picture it takes (`VAEEncode`: pixels in, a latent out, no latent in). */
const makesLatent = (use: Use, one: Consumer): boolean =>
  use.outputs.includes('LATENT') && !use.takes('LATENT') && one.input === 'pixels';

/** The end of a way that reaches a node of no known use: a size it gives to numbers, else a picture with no meaning. */
const endKind = (outputs: readonly string[]): Kind =>
  outputs.length > 0 && outputs.every((out) => out === 'INT') ? 'size' : 'other';

/** Where one consumer of a picture takes it. */
function sinkOf(at: Walker, one: Consumer, seen: Set<string>): Sink[] {
  const cls = at.graph[one.node]?.class_type ?? '';
  const outputs = at.specs[cls]?.output ?? [];
  const inputs = inputsOf(at.specs, cls);
  const type = inputType(at.specs, cls, one.input);
  const sink = (kind: Kind): Sink[] => [{ kind, node: one.node, input: one.input }];
  const takes = (...types: string[]): boolean =>
    inputs.some(([, [taken]]) => types.includes(String(taken)));
  if (type === 'MASK') {
    return sink('mask');
  }
  const use: Use = { takes, type, outputs };
  if (makesLatent(use, one)) {
    return latentSinks(at, one.node, seen);
  }
  const kind = USES.find(([applies]) => applies(use))?.[1];
  if (kind !== undefined) {
    return sink(kind);
  }
  if (isTransform(outputs)) {
    return picturesFrom(at, one.node, seen);
  }
  return sink(endKind(outputs));
}

/** The ends of the ways the outputs of a node take. */
function picturesFrom(at: Walker, id: string, seen: Set<string>): Sink[] {
  return consumersOf(at.graph, id).flatMap((one) => {
    const key = `${one.node}.${one.input}`;
    if (seen.has(key)) {
      return [];
    }
    seen.add(key);
    return sinkOf(at, one, seen);
  });
}

/**
 * The inputs to cut so nothing the picture fed stays: every way from the picture to the output must cross an optional input, which
 * is cut there, and the nodes before it fall out of the graph. `undefined` when some way crosses none (the graph needs the picture).
 */
function dropOf(at: Walker, id: string): TemplateSlot[] | undefined {
  const cuts = new Map<string, TemplateSlot>();
  const seen = new Set<string>();
  const visit = (from: string): boolean => {
    if (seen.has(from)) {
      return true;
    }
    seen.add(from);
    for (const one of consumersOf(at.graph, from)) {
      const cls = at.graph[one.node]?.class_type ?? '';
      if (OUTPUTS.includes(cls)) {
        return false;
      }
      if (readsSizeOnly(at, one.node)) {
        continue;
      }
      if (isOptionalInput(at.specs, cls, one.input)) {
        cuts.set(`${one.node}.${one.input}`, { node: one.node, input: one.input });
      } else if (!visit(one.node)) {
        return false;
      }
    }
    return true;
  };
  return visit(id) && cuts.size > 0 ? [...cuts.values()] : undefined;
}

/** One `LoadImage` of the cone, read. */
interface Loaded {
  readonly id: string;
  readonly kind: 'ref' | 'init' | 'control' | 'style' | 'image' | 'mask-file';
  readonly sinks: readonly Sink[];
}

/** The kind of a picture by its ends, in the order of precedence: a reference, the start picture, a control, a style, anything else. */
function kindOf(sinks: readonly Sink[]): Loaded['kind'] {
  const kinds = new Set(sinks.map(({ kind }) => kind));
  const first = (['ref', 'init', 'control', 'style'] as const).find((one) => kinds.has(one));
  if (first !== undefined) {
    return first;
  }
  return kinds.size > 0 && [...kinds].every((one) => one === 'mask') ? 'mask-file' : 'image';
}

/** The place of a reference's first input among the inputs of the node it enters, so references fill the encoder's slots in order. */
function slotRank(at: Walker, sinks: readonly Sink[]): number {
  const ranks = sinks
    .filter(({ kind }) => kind === 'ref')
    .map(({ node, input }) => {
      const names = inputsOf(at.specs, at.graph[node]?.class_type ?? '').map(([name]) => name);
      const place = names.findIndex((name) => name === input || input.startsWith(`${name}.`));
      return place < 0 ? names.length : place;
    });
  return ranks.length === 0 ? 0 : Math.min(...ranks);
}

/** Orders references: the ones the graph cannot run without first, then by the slot they enter. */
function refOrder(at: Walker, loads: readonly Loaded[]): Loaded[] {
  const needed = (one: Loaded): number => (dropOf(at, one.id) === undefined ? 0 : 1);
  return loads.toSorted(
    (a, b) =>
      needed(a) - needed(b) ||
      slotRank(at, a.sinks) - slotRank(at, b.sinks) ||
      compareNodeIds(a.id, b.id),
  );
}

/** The slot of a picture: its `LoadImage`'s `image`, with the inputs that drop it when the graph can run without. */
function slotOf(at: Walker, id: string): PictureSlot {
  const drop = dropOf(at, id);
  return { node: id, input: 'image', ...(drop === undefined ? {} : { drop }) };
}

/** What the binder finds of the pictures a template takes. */
export interface BoundPictures {
  readonly pictures?: Pictures;
  readonly images?: Record<string, PictureSlot[]>;
}

/** Every `LoadImage` of the cone, read, in node order. */
function loadsOf(at: Walker): Loaded[] {
  return Object.entries(at.graph)
    .filter(
      ([, node]) =>
        node.class_type.startsWith('LoadImage') && typeof node.inputs.image === 'string',
    )
    .map(([id]) => {
      const sinks = picturesFrom(at, id, new Set());
      return { id, kind: kindOf(sinks), sinks };
    })
    .toSorted((a, b) => compareNodeIds(a.id, b.id));
}

/** The named inputs: the control and style pictures, and every picture that gave no meaning (a second start picture too). */
function namedOf(
  at: Walker,
  loads: readonly Loaded[],
  spare: readonly Loaded[],
): Record<string, PictureSlot[]> {
  const named: Record<string, PictureSlot[]> = {};
  const groups: [string, readonly Loaded[]][] = [
    ['control', loads.filter(({ kind }) => kind === 'control')],
    ['style', loads.filter(({ kind }) => kind === 'style')],
    ['image', [...spare, ...loads.filter(({ kind }) => kind === 'image')]],
  ];
  for (const [name, found] of groups) {
    if (found.length > 0) {
      named[name] = found.map(({ id }) => slotOf(at, id));
    }
  }
  return named;
}

/** The inputs that take a mask from a picture, without repeats, in the order they were found. */
function maskInputs(loads: readonly Loaded[]): TemplateSlot[] {
  return uniqueSlots(
    loads
      .flatMap(({ sinks }) => sinks.filter(({ kind }) => kind === 'mask'))
      .map(({ node, input }) => ({ node, input })),
  );
}

/** The `pixels` input that makes the sampler's latent from a picture, which a job scales to the size it draws. */
function fitOf(sample: Sampling, taken: boolean): TemplateSlot | undefined {
  const { fed } = sample;
  return taken && fed !== undefined && isLink(fed.node.inputs.pixels)
    ? { node: fed.id, input: 'pixels' }
    : undefined;
}

/**
 * The pictures of a bound graph: the slots of the references, the start picture and the named inputs, the inputs the soft mask
 * replaces and the `pixels` a job scales. Empty for a graph with no `LoadImage` in the cone, or without the node list.
 */
export function picturesOf(
  read: Reader,
  graph: ComfyGraph,
  sample: Sampling,
  size: TemplateBindings['size'],
): BoundPictures {
  const { specs } = read;
  if (specs === undefined) {
    return {};
  }
  const sizes = new Set(
    size.flatMap(({ node, width, height }) => [`${node}.${width}`, `${node}.${height}`]),
  );
  const at: Walker = { graph, specs, sizes };
  const loads = loadsOf(at);
  const [init, ...more] = loads.filter(({ kind }) => kind === 'init');
  if (init === undefined) {
    refuseLooseMask(graph, loads);
  }
  const refs = refOrder(
    at,
    loads.filter(({ kind }) => kind === 'ref'),
  ).map(({ id }) => slotOf(at, id));
  const masks = init === undefined ? [] : maskInputs(loads);
  const fit = fitOf(sample, init !== undefined || refs.length > 0);
  const pictures: Pictures = {
    ...(refs.length === 0 ? {} : { refs }),
    ...(init === undefined ? {} : { init: slotOf(at, init.id) }),
    ...(masks.length === 0 ? {} : { mask: masks }),
    ...(fit === undefined ? {} : { fit }),
  };
  const named = namedOf(at, loads, more);
  return {
    ...(Object.keys(pictures).length === 0 ? {} : { pictures }),
    ...(Object.keys(named).length === 0 ? {} : { images: named }),
  };
}

/**
 * Refuses a graph with no start picture that loads a mask picture: the job's mask is taken only beside a start picture, so that
 * `LoadImage` would stay bound to the template's own file.
 */
function refuseLooseMask(graph: ComfyGraph, loads: readonly Loaded[]): void {
  const loose = loads.find(({ kind }) => kind === 'mask-file');
  if (loose !== undefined) {
    stop('wrong-upstream', `the mask of ${loose.id} masks no start picture`, {
      id: loose.id,
      cls: graph[loose.id]?.class_type ?? '',
    });
  }
}

/** The slots without repeats, in the order they were found. */
function uniqueSlots(slots: readonly TemplateSlot[]): TemplateSlot[] {
  const seen = new Set<string>();
  return slots.filter(({ node, input }) => {
    const key = `${node}.${input}`;
    return !seen.has(key) && seen.add(key);
  });
}
