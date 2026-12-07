/**
 * The reader of a cut graph for the binder: finds nodes, takes plain values, follows an input to its upstream
 * node of an expected class, and stops with a typed refusal.
 */
import { compareNodeIds, reachableFrom } from '@onart/contracts';

import { OUTPUTS } from './allow.ts';

import type { ComfyGraph, NodeClassSpec, ObjectInfoFixture } from '@onart/contracts';
import type { TemplateSlot } from '@onart/contracts';
import type { Link } from './convert-context.ts';

/** The engine's node list: what each class takes and gives. The binder reads shapes from it when it is given one. */
export type NodeSpecs = ObjectInfoFixture['specs'];

/** One input spec of the node list: `[type or option list, options?]`. */
export type InputSpecOf = readonly [unknown, Record<string, unknown>?];

/** The inputs of a class (required, then optional) with their spec, in the engine's order; none without a node list. */
export function inputsOf(specs: NodeSpecs | undefined, cls: string): [string, InputSpecOf][] {
  const spec: NodeClassSpec | undefined = specs?.[cls];
  return [
    ...Object.entries(spec?.input.required ?? {}),
    ...Object.entries(spec?.input.optional ?? {}),
  ];
}

/** The spec of one input of a class, required or optional; none when the node list does not tell. */
export const inputSpecOf = (
  specs: NodeSpecs | undefined,
  cls: string,
  input: string,
): InputSpecOf | undefined =>
  specs?.[cls]?.input.required?.[input] ?? specs?.[cls]?.input.optional?.[input];

/** Whether the node list calls an input a multi-line text. */
export const isMultiline = (spec: InputSpecOf): boolean =>
  spec[0] === 'STRING' && spec[1]?.multiline === true;

/** Whether a node types a text of its own (a multi-line input it holds): it adds to the prompt, so it is not a plain pass-through. */
export const hasOwnText = (
  specs: NodeSpecs | undefined,
  node: { class_type: string; inputs: Record<string, unknown> },
): boolean =>
  inputsOf(specs, node.class_type).some(([name, spec]) => isMultiline(spec) && name in node.inputs);

/**
 * The input a conditioning node that only passes a prompt on (`ReferenceLatent`, `ControlNetApplyAdvanced`, `StyleModelApply`,
 * `InpaintModelConditioning`: as many CONDITIONING inputs as outputs, per the node list) reads its output `output` from: the same place
 * among the CONDITIONING inputs as the output has among the outputs. `undefined` for any other node.
 */
export function conditioningInput(
  specs: NodeSpecs | undefined,
  cls: string,
  output: number,
): string | undefined {
  const outputs = specs?.[cls]?.output ?? [];
  if (outputs[output] !== 'CONDITIONING') {
    return undefined;
  }
  const inputs = inputsOf(specs, cls)
    .filter(([, [type]]) => type === 'CONDITIONING')
    .map(([name]) => name);
  const place = outputs.slice(0, output).filter((type) => type === 'CONDITIONING').length;
  const count = outputs.filter((type) => type === 'CONDITIONING').length;
  return inputs.length === count ? inputs[place] : undefined;
}

/** Why a converted graph is not bound. */
export type BindRefusalCode =
  | 'no-output'
  | 'no-sampler'
  | 'two-samplers'
  | 'linked-value'
  | 'wrong-upstream'
  | 'no-encoder'
  | 'same-text-node'
  | 'no-latent'
  | 'file-without-url'
  | 'folder-mismatch';

/** One refusal of the binder. */
export interface BindRefusal {
  readonly code: BindRefusalCode;
  readonly node?: string;
  readonly class?: string;
  readonly message: string;
}

/** One node of the API graph. */
export type Node = ComfyGraph[string];

/** Thrown by {@link stop}; caught by `bindGraph`. */
export class Refused extends Error {
  readonly refusal: BindRefusal;

  constructor(refusal: BindRefusal) {
    super(refusal.message);
    this.refusal = refusal;
  }
}

/** Whether an input value is a link. */
export const isLink = (value: unknown): value is Link => Array.isArray(value);

/** Stops the bind with a typed refusal. */
export const stop = (
  code: BindRefusalCode,
  message: string,
  node?: { id: string; cls: string },
): never => {
  throw new Refused({
    code,
    message,
    ...(node === undefined ? {} : { node: node.id, class: node.cls }),
  });
};

/** Whether a class turns a latent into a picture. */
const isDecode = (cls: string): boolean => cls.startsWith('VAEDecode');

/** How far each node is from the graph's sources: the longest chain of links behind it (a cycle is cut where it closes). */
function depths(graph: ComfyGraph): Map<string, number> {
  const known = new Map<string, number>();
  const walking = new Set<string>();
  const depthOf = (id: string): number => {
    const seen = known.get(id);
    const node = graph[id];
    if (seen !== undefined || walking.has(id) || node === undefined) {
      return seen ?? 0;
    }
    walking.add(id);
    const links = Object.values(node.inputs).filter(isLink);
    const depth = links.length === 0 ? 0 : 1 + Math.max(...links.map((link) => depthOf(link[0])));
    walking.delete(id);
    known.set(id, depth);
    return depth;
  };
  Object.keys(graph).forEach(depthOf);
  return known;
}

/**
 * The output that shows the template's picture. Of several (a preview beside a save, a first pass shown and the last one saved) it is
 * the one the last decode feeds: the decode furthest from the sources in the output's own cone. A tie goes to a `SaveImage`, then to
 * the lowest node id.
 */
function liveOutput(graph: ComfyGraph, outputs: readonly string[]): string {
  const depth = depths(graph);
  const score = (output: string): number =>
    Math.max(
      -1,
      ...[...reachableFrom(graph, output)]
        .filter((id) => isDecode(graph[id]?.class_type ?? ''))
        .map((id) => depth.get(id) ?? 0),
    );
  const saves = (id: string): number => Number(graph[id]?.class_type === 'SaveImage');
  const ranked = outputs.toSorted(
    (a, b) => score(b) - score(a) || saves(b) - saves(a) || compareNodeIds(a, b),
  );
  return ranked[0] ?? '';
}

/** The graph cut to what the one live output reaches, and that output's id. */
export function cutGraph(graph: ComfyGraph): { graph: ComfyGraph; output: string } {
  const outputs = Object.entries(graph)
    .filter(([, node]) => OUTPUTS.includes(node.class_type))
    .map(([id]) => id);
  if (outputs.length === 0) {
    return stop('no-output', 'the graph has no SaveImage or PreviewImage');
  }
  const output = outputs.length === 1 ? (outputs[0] ?? '') : liveOutput(graph, outputs);
  const keep = reachableFrom(graph, output);
  return {
    graph: Object.fromEntries(Object.entries(graph).filter(([id]) => keep.has(id))),
    output,
  };
}

/**
 * A reader of the cut graph: nodes by id, inputs that must be plain values, upstream nodes that must be of a class, the input
 * of each two-sided string node the template types its text into (`typed`, by node id) and the engine's node list when there is one
 * (`specs`: the binder then reads shapes from it instead of from class names).
 */
export function reader(
  graph: ComfyGraph,
  typed: Readonly<Record<string, string>> = {},
  specs?: NodeSpecs,
) {
  const node = (id: string): { id: string; node: Node } => {
    const found = graph[id];
    return found === undefined
      ? stop('wrong-upstream', `node ${id} is missing`)
      : { id, node: found };
  };
  /** The node of an id, or `undefined` when the graph has none. */
  const peek = (id: string): { id: string; node: Node } | undefined => {
    const found = graph[id];
    return found === undefined ? undefined : { id, node: found };
  };
  /** The slot of a plain-valued input; a link there is refused. */
  const slot = (at: { id: string; node: Node }, input: string): TemplateSlot => {
    const value = at.node.inputs[input];
    if (value === undefined) {
      return stop('linked-value', `${at.node.class_type}.${input} is absent`, {
        id: at.id,
        cls: at.node.class_type,
      });
    }
    if (isLink(value)) {
      return stop('linked-value', `${at.node.class_type}.${input} is linked, not a value`, {
        id: at.id,
        cls: at.node.class_type,
      });
    }
    return { node: at.id, input };
  };
  /**
   * The slot of a size input: a plain value, or a link to a node that reads a picture's size (`GetImageSize`: it takes an image in and
   * gives numbers), which the job's size takes the place of.
   */
  const sizeSlot = (at: { id: string; node: Node }, input: string): TemplateSlot => {
    const value = at.node.inputs[input];
    const from = isLink(value) ? graph[value[0]] : undefined;
    const readsPicture =
      from !== undefined &&
      inputsOf(specs, from.class_type).some(([, [type]]) => type === 'IMAGE') &&
      (specs?.[from.class_type]?.output ?? []).every((type) => type === 'INT');
    return readsPicture ? { node: at.id, input } : slot(at, input);
  };
  const value = (at: { id: string; node: Node }, input: string): string | number | boolean => {
    slot(at, input);
    return at.node.inputs[input] as string | number | boolean;
  };
  /** The node a link input comes from, which must be of one of `classes` (any class when none is given). */
  const upstream = (
    at: { id: string; node: Node },
    input: string,
    classes?: readonly string[],
  ): { id: string; node: Node } => {
    const link = at.node.inputs[input];
    if (!isLink(link)) {
      return stop('wrong-upstream', `${at.node.class_type}.${input} is not linked`, {
        id: at.id,
        cls: at.node.class_type,
      });
    }
    const from = node(link[0]);
    if (classes !== undefined && !classes.includes(from.node.class_type)) {
      return stop(
        'wrong-upstream',
        `${at.node.class_type}.${input} comes from ${from.node.class_type}, expected ${classes.join(' or ')}`,
        { id: from.id, cls: from.node.class_type },
      );
    }
    return from;
  };
  return { node, peek, slot, sizeSlot, value, upstream, typed, specs };
}

/** A reader over a cut graph. */
export type Reader = ReturnType<typeof reader>;

/** A node with its id. */
export interface At {
  readonly id: string;
  readonly node: Node;
}
