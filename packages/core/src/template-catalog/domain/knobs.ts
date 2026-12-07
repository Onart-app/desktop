/**
 * A model's own knobs, read from a bound graph and the engine's node list: a literal input of a node that no job
 * value, loader or sampler owns, typed by the node list. Pure; a new family's knob needs no code here.
 */
import { compareNodeIds, comboChoices, knobTrack, loaderRowOf } from '@onart/contracts';

import { SAMPLERS } from './allow.ts';
import { inputsOf, isLink } from './bind-read.ts';

import type {
  ComfyGraph,
  KnobBinding,
  ManifestKnob,
  ManifestKnobs,
  TemplateBindings,
  TemplateSlot,
} from '@onart/contracts';
import type { InputSpecOf, NodeSpecs } from './bind-read.ts';

/** A knob a node list cannot give: the overlay names the node to splice in, and the knob's value when a job leaves it. */
export interface KnobSplice {
  /** The node class spliced in when a job sets the knob. */
  readonly class: string;
  /** The input of that class the knob's value lands in. */
  readonly input: string;
  /** The input of that class that takes the link the node is spliced into. */
  readonly through: string;
  /** What the engine does with no such node: the knob's value that leaves the graph as it is. */
  readonly default: number;
}

/** What {@link knobsOf} reads a graph into: the manifest's knobs and where each lands. */
export interface ReadKnobs {
  readonly knobs: ManifestKnobs;
  readonly bindings: Record<string, KnobBinding>;
}

/** Inputs that have a door of their own, tie the graph's recipe together, or say where the engine keeps its work (memory's to judge), wherever they stand. */
const FROZEN_NAMES: ReadonlySet<string> = new Set([
  'width',
  'height',
  'denoise',
  'resolution',
  'device',
  'dtype',
]);

/** The digits a default shows: a template's editor leaves `6.000000000000001`, which means 6. */
const CLEAN_DIGITS = 12;

/** The inputs a job value is written into: not a knob. */
function boundSlots(bindings: TemplateBindings): Set<string> {
  const slots: (TemplateSlot | undefined)[] = [
    bindings.positive,
    bindings.negative,
    ...(bindings.positiveAlso ?? []),
    ...(bindings.negativeAlso ?? []),
    bindings.seed,
    bindings.steps,
    bindings.cfg,
    bindings.sampler,
    bindings.scheduler,
    ...Object.values(bindings.files),
    ...bindings.size.flatMap((size) => [
      { node: size.node, input: size.width },
      { node: size.node, input: size.height },
      ...(size.batch === undefined ? [] : [{ node: size.node, input: size.batch }]),
    ]),
  ];
  return new Set(
    slots.flatMap((slot) => (slot === undefined ? [] : [`${slot.node}:${slot.input}`])),
  );
}

/** Whether a number is a whole one the node list calls an `INT`. */
const isInt = (type: unknown): boolean => type === 'INT';

/** What every kind of knob takes from the node list's options: the «advanced» mark and the tooltip. */
function commonOf(options: Readonly<Record<string, unknown>>): Pick<ManifestKnob, 'more' | 'hint'> {
  return {
    ...(options.advanced === true ? { more: true as const } : {}),
    ...(typeof options.tooltip === 'string' && options.tooltip !== ''
      ? { hint: options.tooltip }
      : {}),
  };
}

/** A list of two words or more with the graph's value on it as a choice. */
function choiceKnob(
  spec: InputSpecOf,
  value: string | number | boolean,
  common: Pick<ManifestKnob, 'more' | 'hint'>,
): ManifestKnob | undefined {
  const choices = comboChoices(spec)?.filter((one): one is string => typeof one === 'string');
  return choices !== undefined &&
    choices.length >= 2 &&
    typeof value === 'string' &&
    choices.includes(value)
    ? { ...common, kind: 'choice', default: value, options: choices }
    : undefined;
}

/** A graph value the node list's type takes, or `undefined`. */
function knobOf(spec: InputSpecOf, value: string | number | boolean): ManifestKnob | undefined {
  const [type, options = {}] = spec;
  const common = commonOf(options);
  if (type === 'FLOAT' || type === 'INT') {
    return numberKnob(type, options, value, common);
  }
  if (type === 'BOOLEAN') {
    return typeof value === 'boolean' ? { ...common, kind: 'switch', default: value } : undefined;
  }
  return choiceKnob(spec, value, common);
}

/** A `FLOAT` or `INT` input as a number knob: the node's bound, step and the slider's ends. */
function numberKnob(
  type: unknown,
  options: Readonly<Record<string, unknown>>,
  value: string | number | boolean,
  common: Pick<ManifestKnob, 'more' | 'hint'>,
): ManifestKnob | undefined {
  const bound = (key: 'min' | 'max', fallback: number): number =>
    typeof options[key] === 'number' ? options[key] : fallback;
  const min = bound('min', -Number.MAX_SAFE_INTEGER);
  const max = bound('max', Number.MAX_SAFE_INTEGER);
  const whole = isInt(type);
  const step =
    typeof options.step === 'number' && options.step > 0 ? options.step : whole ? 1 : 0.01;
  if (
    typeof value !== 'number' ||
    value < min ||
    value > max ||
    (whole && !Number.isInteger(value))
  ) {
    return undefined;
  }
  const clean = Number(value.toPrecision(CLEAN_DIGITS));
  return {
    ...common,
    kind: 'number',
    ...(whole ? { int: true as const } : {}),
    default: clean,
    min,
    max,
    step,
    track: knobTrack({ min, max }, clean),
  };
}

/** The classes whose literals a knob never is: a sampler (its other inputs tie a chain together) and a loader that holds a part. */
function ownedByRecipe(cls: string, specs: NodeSpecs): boolean {
  const spec = specs[cls];
  return (
    (SAMPLERS as readonly string[]).includes(cls) ||
    (spec !== undefined && loaderRowOf(cls, spec)?.side === 'hold')
  );
}

/** Whether an input is a seed (`control_after_generate`), a string or a node's dynamic group: the template's wiring, not the picture's. */
function isWiring(spec: InputSpecOf): boolean {
  const [type, options] = spec;
  return (
    options?.control_after_generate !== undefined ||
    type === 'STRING' ||
    (typeof type === 'string' && type.startsWith('COMFY_'))
  );
}

/** Whether a class gives only text (`TextGenerate`, `StringReplace`): its literals are wiring too. */
const givesOnlyText = (specs: NodeSpecs, cls: string): boolean => {
  const outputs = specs[cls]?.output ?? [];
  return outputs.length > 0 && outputs.every((type) => type === 'STRING');
};

/** The name of a knob: the input's, a repeat numbered in node order (`guidance`, `guidance2`). */
function nameFor(taken: ReadonlySet<string>, input: string): string {
  let name = input;
  for (let number = 2; taken.has(name); number += 1) {
    name = `${input}${String(number)}`;
  }
  return name;
}

const NAME = /^[a-z][a-z0-9_]*$/;

/** Whether a node keeps all its literals: the latent source, a sampler, a holding loader or a node that only makes text. */
const keepsLiterals = (cls: string, specs: NodeSpecs, isLatent: boolean): boolean =>
  isLatent || ownedByRecipe(cls, specs) || givesOnlyText(specs, cls);

/** The knob of one input of a node, or `undefined` when a job value, a door or the template's wiring owns it. */
function inputKnob(
  [input, spec]: [string, InputSpecOf],
  value: string | number | boolean | readonly [string, number] | undefined,
  owned: boolean,
): ManifestKnob | undefined {
  const free =
    value !== undefined &&
    !isLink(value) &&
    !owned &&
    NAME.test(input) &&
    !FROZEN_NAMES.has(input) &&
    !isWiring(spec);
  return free ? knobOf(spec, value) : undefined;
}

/** Every free literal of the graph as a knob, in node order. */
function graphKnobs(graph: ComfyGraph, bindings: TemplateBindings, specs: NodeSpecs): ReadKnobs {
  const bound = boundSlots(bindings);
  const latents = new Set(bindings.size.map((size) => size.node));
  const knobs: Record<string, ManifestKnob> = {};
  const slots: Record<string, KnobBinding> = {};
  for (const id of Object.keys(graph).sort(compareNodeIds)) {
    const node = graph[id];
    if (node === undefined || keepsLiterals(node.class_type, specs, latents.has(id))) {
      continue;
    }
    for (const entry of inputsOf(specs, node.class_type)) {
      const [input] = entry;
      const knob = inputKnob(entry, node.inputs[input], bound.has(`${id}:${input}`));
      if (knob !== undefined) {
        const name = nameFor(new Set(Object.keys(knobs)), input);
        knobs[name] = knob;
        slots[name] = { slots: [{ node: id, input }] };
      }
    }
  }
  return { knobs, bindings: slots };
}

/**
 * The link a splice goes into: the positive input of the sampler, or of the guider it takes (`BasicGuider`'s `conditioning`,
 * `CFGGuider`'s `positive`). `undefined` when the graph has no such link.
 */
function positiveLink(graph: ComfyGraph): TemplateSlot | undefined {
  for (const [id, node] of Object.entries(graph)) {
    if (!(SAMPLERS as readonly string[]).includes(node.class_type)) {
      continue;
    }
    const guider = node.inputs.guider;
    const holder = isLink(guider) ? { id: guider[0], node: graph[guider[0]] } : { id, node };
    const input = ['positive', 'conditioning'].find((one) => isLink(holder.node?.inputs[one]));
    if (input !== undefined) {
      return { node: holder.id, input };
    }
  }
  return undefined;
}

/** A splice knob: the class's input typed by the node list, its bound, and the overlay's default. */
function spliceKnob(
  graph: ComfyGraph,
  specs: NodeSpecs,
  splice: KnobSplice,
): { knob: ManifestKnob; binding: KnobBinding } | undefined {
  const spec = inputsOf(specs, splice.class).find(([input]) => input === splice.input)?.[1];
  const at = positiveLink(graph);
  const knob = spec === undefined ? undefined : knobOf(spec, splice.default);
  return knob === undefined || at === undefined
    ? undefined
    : {
        knob,
        binding: {
          splice: { class: splice.class, input: splice.input, through: splice.through, at },
        },
      };
}

/**
 * The knobs of a bound graph. With the node list: a literal input of a node, typed by it (`FLOAT` and `INT` a
 * number inside the node's bound, `BOOLEAN` a switch, a list of two words or more a choice), left out when a job value, a holding
 * loader, a sampler, the latent or the template's text wiring owns it. `splices` add what the graph has no node for (`guidance` on a
 * FLUX that the engine runs at its own default): a node spliced in only when a job sets it. Without a node list: none.
 */
export function knobsOf(
  graph: ComfyGraph,
  bindings: TemplateBindings,
  specs: NodeSpecs | undefined,
  splices: Readonly<Record<string, KnobSplice>> = {},
): ReadKnobs {
  if (specs === undefined) {
    return { knobs: {}, bindings: {} };
  }
  const read = graphKnobs(graph, bindings, specs);
  const knobs = { ...read.knobs };
  const placed = { ...read.bindings };
  for (const [name, splice] of Object.entries(splices)) {
    const made = name in knobs ? undefined : spliceKnob(graph, specs, splice);
    if (made !== undefined) {
      knobs[name] = made.knob;
      placed[name] = made.binding;
    }
  }
  return { knobs, bindings: placed };
}
